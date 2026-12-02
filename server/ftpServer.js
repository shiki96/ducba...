import net from 'node:net';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

/**
 * Lightweight pure-Node FTP server for direct wireless photo transfer
 * from Sony, Canon, Fujifilm, and Nikon cameras over Wi-Fi / Hotspot.
 */
export class CameraFtpServer {
  constructor({ port = 2121, host = '0.0.0.0', getTargetDir, onFileReceived, onLog }) {
    this.port = port;
    this.host = host;
    this.getTargetDir = getTargetDir;
    this.onFileReceived = onFileReceived;
    this.onLog = onLog || (() => {});
    this.server = null;
    this.activePort = port;
    this.connections = new Set();
  }

  start() {
    return new Promise((resolve, reject) => {
      this.server = net.createServer((socket) => this._handleControlConnection(socket));
      this.server.on('error', (err) => {
        if (err.code === 'EADDRINUSE' && this.port !== 0) {
          this.onLog(`FTP port ${this.port} in use, trying ephemeral port`);
          this.server.listen(0, this.host);
        } else {
          reject(err);
        }
      });
      this.server.listen(this.port, this.host, () => {
        const addr = this.server.address();
        this.activePort = typeof addr === 'object' && addr ? addr.port : this.port;
        this.onLog(`Camera FTP listening on ${this.host}:${this.activePort}`);
        resolve(this.activePort);
      });
    });
  }

  async stop() {
    for (const sock of this.connections) {
      sock.destroy();
    }
    this.connections.clear();
    if (!this.server) return;
    await new Promise((resolve) => this.server.close(() => resolve()));
    this.server = null;
  }

  _normalizeIpv4(addr) {
    if (!addr) return '127.0.0.1';
    if (addr.startsWith('::ffff:')) return addr.slice(7);
    if (addr === '::1') return '127.0.0.1';
    return addr;
  }

  _handleControlConnection(socket) {
    this.connections.add(socket);
    let cwd = '/';
    let pasvServer = null;
    let pasvDataSocket = null;
    let pasvWaiters = [];
    let activeEndpoint = null;
    let buffer = '';

    const send = (line) => {
      if (!socket.destroyed) {
        socket.write(`${line}\r\n`);
      }
    };

    const closeData = () => {
      if (pasvDataSocket && !pasvDataSocket.destroyed) {
        pasvDataSocket.destroy();
      }
      pasvDataSocket = null;
      if (pasvServer) {
        pasvServer.close();
        pasvServer = null;
      }
      pasvWaiters = [];
      activeEndpoint = null;
    };

    const acquireDataSocket = () =>
      new Promise((resolve, reject) => {
        if (pasvDataSocket && !pasvDataSocket.destroyed) {
          const s = pasvDataSocket;
          pasvDataSocket = null;
          resolve(s);
          return;
        }
        if (activeEndpoint) {
          const client = net.createConnection(activeEndpoint.port, activeEndpoint.host, () => {
            resolve(client);
          });
          client.on('error', reject);
          return;
        }
        if (!pasvServer) {
          reject(new Error('No passive or active data channel opened'));
          return;
        }
        const timer = setTimeout(() => {
          reject(new Error('Data connection timeout'));
        }, 15000);
        pasvWaiters.push((sock) => {
          clearTimeout(timer);
          resolve(sock);
        });
      });

    send('220 DucBaSnap Camera FTP Ready');

    socket.on('data', async (chunk) => {
      buffer += chunk.toString('utf8');
      let idx;
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const rawLine = buffer.slice(0, idx).replace(/\r$/, '');
        buffer = buffer.slice(idx + 1);
        if (!rawLine.trim()) continue;

        const spaceIdx = rawLine.indexOf(' ');
        const cmd = (spaceIdx === -1 ? rawLine : rawLine.slice(0, spaceIdx)).toUpperCase();
        const arg = spaceIdx === -1 ? '' : rawLine.slice(spaceIdx + 1).trim();

        try {
          await handleCommand(cmd, arg);
        } catch (err) {
          this.onLog(`FTP command error (${cmd}): ${err.message}`);
          send('451 Requested action aborted');
        }
      }
    });

    socket.on('close', () => {
      this.connections.delete(socket);
      closeData();
    });

    socket.on('error', () => {
      this.connections.delete(socket);
      closeData();
    });

    const handleCommand = async (cmd, arg) => {
      switch (cmd) {
        case 'USER':
          send('331 User OK, password optional');
          break;
        case 'PASS':
          send('230 Camera logged in');
          break;
        case 'SYST':
          send('215 UNIX Type: L8');
          break;
        case 'FEAT':
          send('211-Features:\r\n UTF8\r\n PASV\r\n EPSV\r\n SIZE\r\n211 End');
          break;
        case 'OPTS':
          send('200 OK');
          break;
        case 'PWD':
        case 'XPWD':
          send(`257 "${cwd}" is current directory`);
          break;
        case 'CWD':
        case 'XCWD':
          cwd = arg.startsWith('/') ? arg : path.posix.join(cwd, arg);
          send('250 Directory changed');
          break;
        case 'CDUP':
          cwd = path.posix.dirname(cwd);
          send('250 Directory changed');
          break;
        case 'MKD':
        case 'XMKD':
          send(`257 "${arg}" created`);
          break;
        case 'TYPE':
        case 'MODE':
        case 'STRU':
        case 'NOOP':
          send('200 OK');
          break;
        case 'SIZE':
          send('550 File not found');
          break;
        case 'PASV': {
          closeData();
          const localIp = this._normalizeIpv4(socket.localAddress);
          pasvServer = net.createServer((dataSock) => {
            if (pasvWaiters.length > 0) {
              const waiter = pasvWaiters.shift();
              waiter(dataSock);
            } else {
              pasvDataSocket = dataSock;
            }
          });
          await new Promise((res) => pasvServer.listen(0, '0.0.0.0', res));
          const { port } = pasvServer.address();
          const p1 = (port >> 8) & 0xff;
          const p2 = port & 0xff;
          const ipParts = localIp.split('.');
          send(`227 Entering Passive Mode (${ipParts.join(',')},${p1},${p2})`);
          break;
        }
        case 'EPSV': {
          closeData();
          pasvServer = net.createServer((dataSock) => {
            if (pasvWaiters.length > 0) {
              const waiter = pasvWaiters.shift();
              waiter(dataSock);
            } else {
              pasvDataSocket = dataSock;
            }
          });
          await new Promise((res) => pasvServer.listen(0, '0.0.0.0', res));
          const { port } = pasvServer.address();
          send(`229 Entering Extended Passive Mode (|||${port}|)`);
          break;
        }
        case 'PORT': {
          closeData();
          const parts = arg.split(',').map((n) => parseInt(n, 10));
          if (parts.length !== 6 || parts.some(Number.isNaN)) {
            send('501 Syntax error in PORT');
            break;
          }
          activeEndpoint = {
            host: `${parts[0]}.${parts[1]}.${parts[2]}.${parts[3]}`,
            port: (parts[4] << 8) + parts[5],
          };
          send('200 PORT command successful');
          break;
        }
        case 'LIST':
        case 'NLST': {
          send('150 Opening data connection for directory listing');
          try {
            const dataSock = await acquireDataSocket();
            dataSock.end('');
            send('226 Transfer complete');
          } catch {
            send('425 Can not open data connection');
          } finally {
            closeData();
          }
          break;
        }
        case 'STOR':
        case 'APPE': {
          const baseName = path.basename(arg.replace(/\\/g, '/')) || `CAM_${Date.now()}.jpg`;
          const targetDir = await this.getTargetDir();
          await fsp.mkdir(targetDir, { recursive: true });
          const uniqueName = `${Date.now()}_${baseName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
          const tempPath = path.join(targetDir, `.tmp_${uniqueName}`);
          const finalPath = path.join(targetDir, uniqueName);

          send('150 Opening binary mode data connection');
          let dataSock;
          try {
            dataSock = await acquireDataSocket();
          } catch {
            send('425 Can not open data connection');
            closeData();
            break;
          }

          const writeStream = fs.createWriteStream(tempPath);
          await new Promise((resolve, reject) => {
            dataSock.pipe(writeStream);
            writeStream.on('finish', resolve);
            writeStream.on('error', reject);
            dataSock.on('error', reject);
          });

          await fsp.rename(tempPath, finalPath);
          closeData();
          send('226 Transfer complete');

          const ext = path.extname(uniqueName).toLowerCase();
          if (IMAGE_EXTENSIONS.has(ext)) {
            this.onLog(`FTP received image: ${uniqueName}`);
            await this.onFileReceived(uniqueName, finalPath, 'ftp');
          } else {
            this.onLog(`FTP saved non-preview file (${ext}): ${uniqueName}`);
          }
          break;
        }
        case 'QUIT':
          send('221 Goodbye');
          socket.end();
          break;
        default:
          send(`502 Command ${cmd} not implemented`);
      }
    };
  }
}

import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import archiver from 'archiver';
import QRCode from 'qrcode';
import { WebSocketServer } from 'ws';
import { SessionStore } from './sessionStore.js';
import { CameraFtpServer } from './ftpServer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

export function getLocalIps() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        const lowerName = name.toLowerCase();
        // Prioritize Android/Mobile Hotspot & Wi-Fi adapters
        let priority = 3;
        if (addr.address.startsWith('192.168.43.') || addr.address.startsWith('192.168.137.')) {
          priority = 0; // Android / Windows Mobile Hotspot
        } else if (lowerName.includes('wlan') || lowerName.includes('wi-fi') || lowerName.includes('ap')) {
          priority = 1;
        } else if (addr.address.startsWith('192.168.')) {
          priority = 2;
        }
        ips.push({ name, address: addr.address, priority });
      }
    }
  }
  ips.sort((a, b) => a.priority - b.priority);
  return ips;
}

export async function createAppServer({
  port = Number(process.env.PORT || 3456),
  ftpPort = Number(process.env.FTP_PORT || 2121),
  dataDir = path.join(ROOT_DIR, 'data'),
  distDir = path.join(ROOT_DIR, 'client', 'dist'),
  enableWatch = true,
} = {}) {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  const store = new SessionStore(dataDir);
  await store.init();

  const incomingDir = path.join(dataDir, 'incoming');
  await fsp.mkdir(incomingDir, { recursive: true });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  const broadcast = (event, payload) => {
    const msg = JSON.stringify({ event, payload });
    for (const client of wss.clients) {
      if (client.readyState === 1) {
        client.send(msg);
      }
    }
  };

  const registerIncomingFile = async (filename, source = 'upload') => {
    const active = store.getActiveSession();
    const photo = await store.addRawPhoto(active.id, { filename, source });
    broadcast('photo:raw', { sessionId: active.id, photo });
    return { sessionId: active.id, photo };
  };

  // Built-in FTP server for Sony / Canon / Fujifilm / Nikon wireless transfer
  const ftpServer = new CameraFtpServer({
    port: ftpPort,
    getTargetDir: async () => {
      const active = store.getActiveSession();
      const dirs = await store.ensureSessionDirs(active.id);
      return dirs.raw;
    },
    onFileReceived: async (filename) => {
      await registerIncomingFile(filename, 'ftp');
    },
    onLog: (msg) => {
      broadcast('server:log', { message: msg, time: Date.now() });
    },
  });
  const actualFtpPort = await ftpServer.start();

  // Hot-folder watcher for USB OTG / WIA / gPhoto2 / SD reader drops
  const processedIncoming = new Set();
  let watchTimer = null;
  let fsWatcher = null;

  const scanIncomingFolder = async () => {
    try {
      const entries = await fsp.readdir(incomingDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        if (entry.name.startsWith('.')) continue;
        const ext = path.extname(entry.name).toLowerCase();
        if (!IMAGE_EXTS.has(ext)) continue;
        const srcPath = path.join(incomingDir, entry.name);
        if (processedIncoming.has(srcPath)) continue;

        const stat = await fsp.stat(srcPath).catch(() => null);
        if (!stat || stat.size === 0) continue;

        processedIncoming.add(srcPath);
        const active = store.getActiveSession();
        const dirs = await store.ensureSessionDirs(active.id);
        const safeName = `${Date.now()}_${entry.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const destPath = path.join(dirs.raw, safeName);

        try {
          await fsp.rename(srcPath, destPath);
        } catch {
          await fsp.copyFile(srcPath, destPath);
          await fsp.rm(srcPath, { force: true }).catch(() => {});
        }
        await registerIncomingFile(safeName, 'folder');
      }
    } catch {
      // Ignore transient file locks while camera/OS writes file
    }
  };

  if (enableWatch) {
    try {
      fsWatcher = fs.watch(incomingDir, () => {
        setTimeout(() => scanIncomingFolder(), 250);
      });
    } catch {
      // Fallback to interval polling
    }
    watchTimer = setInterval(scanIncomingFolder, 2000);
  }

  // Multer memory storage so files write cleanly into targeted session dirs
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024 },
  });

  // Safe static media routes
  app.get('/media/:sessionId/:kind/:filename', async (req, res) => {
    const { sessionId, kind, filename } = req.params;
    if (kind !== 'raw' && kind !== 'edited') {
      return res.status(400).send('Invalid media kind');
    }
    const safeSession = path.basename(sessionId);
    const safeFile = path.basename(filename);
    const dirs = store.getSessionDirs(safeSession);
    const filePath = path.join(kind === 'raw' ? dirs.raw : dirs.edited, safeFile);
    if (!fs.existsSync(filePath)) {
      return res.status(404).send('Not found');
    }
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.sendFile(filePath);
  });

  // Health & network discovery
  app.get('/api/health', (req, res) => {
    const ips = getLocalIps();
    const active = store.getActiveSession();
    res.json({
      ok: true,
      port: actualHttpPort,
      ftpPort: actualFtpPort,
      ips,
      preferredIp: ips[0]?.address || '127.0.0.1',
      incomingDir,
      activeSessionId: active.id,
      wifiConfig: store.state.wifiConfig,
    });
  });

  // Sessions API
  app.get('/api/sessions', (req, res) => {
    res.json({
      activeSessionId: store.state.activeSessionId,
      sessions: store.listSessions(),
      wifiConfig: store.state.wifiConfig,
    });
  });

  app.post('/api/sessions', async (req, res) => {
    const { name } = req.body || {};
    const session = await store.createSession({ name, setActive: true });
    broadcast('session:changed', { activeSessionId: session.id, session });
    res.status(201).json(session);
  });

  app.post('/api/sessions/:id/activate', (req, res) => {
    const session = store.setActiveSession(req.params.id);
    if (!session) return res.status(404).json({ error: 'Session not found' });
    broadcast('session:changed', { activeSessionId: session.id, session });
    return res.json(session);
  });

  app.get('/api/sessions/:id', (req, res) => {
    const session = store.getSession(req.params.id);
    if (!session) return res.status(404).json({ error: 'Session not found' });
    return res.json(session);
  });

  // Upload raw photo (USB OTG picker, mobile gallery, or simulated camera shot)
  app.post('/api/sessions/:id/upload-raw', upload.array('photos', 30), async (req, res) => {
    const session = store.getSession(req.params.id);
    if (!session) return res.status(404).json({ error: 'Session not found' });
    const source = req.body?.source || 'upload';
    const files = req.files || [];
    if (files.length === 0) {
      return res.status(400).json({ error: 'No photos uploaded' });
    }
    const dirs = await store.ensureSessionDirs(session.id);
    const added = [];
    for (const file of files) {
      const cleanName = path.basename(file.originalname || `IMG_${Date.now()}.jpg`).replace(/[^a-zA-Z0-9._-]/g, '_');
      const uniqueName = `${Date.now()}_${Math.floor(Math.random() * 1000)}_${cleanName}`;
      await fsp.writeFile(path.join(dirs.raw, uniqueName), file.buffer);
      const photo = await store.addRawPhoto(session.id, { filename: uniqueName, source });
      broadcast('photo:raw', { sessionId: session.id, photo });
      added.push(photo);
    }
    return res.status(201).json({ added });
  });

  // Publish edited photo to client gallery
  app.post('/api/sessions/:id/photos/:photoId/publish', upload.single('edited'), async (req, res) => {
    const { id: sessionId, photoId } = req.params;
    const session = store.getSession(sessionId);
    if (!session) return res.status(404).json({ error: 'Session not found' });
    const photo = session.photos.find((p) => p.id === photoId);
    if (!photo) return res.status(404).json({ error: 'Photo not found' });
    if (!req.file) return res.status(400).json({ error: 'Missing edited image file' });

    const dirs = await store.ensureSessionDirs(sessionId);
    const base = path.parse(photo.filename).name;
    const editedFilename = `${base}_ducba.jpg`;
    await fsp.writeFile(path.join(dirs.edited, editedFilename), req.file.buffer);

    let editParams = null;
    if (req.body?.editParams) {
      try {
        editParams = JSON.parse(req.body.editParams);
      } catch {
        editParams = null;
      }
    }

    const updated = store.publishEditedPhoto(sessionId, photoId, {
      editedFilename,
      presetId: req.body?.presetId || null,
      editParams,
    });
    broadcast('photo:published', { sessionId, photo: updated });
    return res.json(updated);
  });

  // Client toggles heart on a photo
  app.post('/api/sessions/:id/photos/:photoId/heart', (req, res) => {
    const { id: sessionId, photoId } = req.params;
    const forced = typeof req.body?.hearted === 'boolean' ? req.body.hearted : undefined;
    const updated = store.toggleHeart(sessionId, photoId, forced);
    if (!updated) return res.status(404).json({ error: 'Photo not found' });
    broadcast('photo:hearted', { sessionId, photo: updated });
    return res.json(updated);
  });

  // Client marks selection complete -> triggers instant notification to photographer
  app.post('/api/sessions/:id/done', (req, res) => {
    const done = req.body?.done !== undefined ? Boolean(req.body.done) : true;
    const session = store.markClientDone(req.params.id, done);
    if (!session) return res.status(404).json({ error: 'Session not found' });
    const heartedCount = session.photos.filter((p) => p.hearted && p.published).length;
    broadcast('session:done', { sessionId: session.id, clientDone: session.clientDone, heartedCount });
    return res.json({ session, heartedCount });
  });

  app.delete('/api/sessions/:id/photos/:photoId', async (req, res) => {
    const ok = await store.deletePhoto(req.params.id, req.params.photoId);
    if (!ok) return res.status(404).json({ error: 'Photo not found' });
    broadcast('photo:deleted', { sessionId: req.params.id, photoId: req.params.photoId });
    return res.json({ ok: true });
  });

  // Single photo download
  app.get('/api/sessions/:id/photos/:photoId/download', (req, res) => {
    const session = store.getSession(req.params.id);
    if (!session) return res.status(404).send('Session not found');
    const photo = session.photos.find((p) => p.id === req.params.photoId);
    if (!photo) return res.status(404).send('Photo not found');
    const dirs = store.getSessionDirs(session.id);
    const filePath = photo.editedFilename
      ? path.join(dirs.edited, photo.editedFilename)
      : path.join(dirs.raw, photo.filename);
    if (!fs.existsSync(filePath)) return res.status(404).send('File not found');
    return res.download(filePath, photo.editedFilename || photo.filename);
  });

  // Batch ZIP download of hearted or all published photos
  app.get('/api/sessions/:id/download-zip', (req, res) => {
    const session = store.getSession(req.params.id);
    if (!session) return res.status(404).send('Session not found');
    const scope = req.query.scope === 'all' ? 'all' : 'hearted';
    const selected = session.photos.filter((p) => {
      if (!p.published) return false;
      return scope === 'all' ? true : p.hearted;
    });
    if (selected.length === 0) {
      return res.status(400).json({ error: 'Chưa có ảnh nào được chọn để tải' });
    }

    const dirs = store.getSessionDirs(session.id);
    const zipName = `DucBaSnap_${session.id}_${scope}.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);

    const archive = archiver('zip', { zlib: { level: 1 } }); // Fast store/low compression for JPEG speed on phone
    archive.on('error', (err) => {
      console.error('ZIP error:', err);
      if (!res.headersSent) res.status(500).end();
    });
    archive.pipe(res);

    for (let i = 0; i < selected.length; i += 1) {
      const p = selected[i];
      const filePath = p.editedFilename
        ? path.join(dirs.edited, p.editedFilename)
        : path.join(dirs.raw, p.filename);
      if (fs.existsSync(filePath)) {
        const idxPrefix = String(i + 1).padStart(2, '0');
        archive.file(filePath, { name: `${idxPrefix}_${p.editedFilename || p.filename}` });
      }
    }
    archive.finalize();
    return undefined;
  });

  // QR code generator (offline SVG/DataURL)
  app.get('/api/sessions/:id/qr', async (req, res) => {
    const session = store.getSession(req.params.id);
    if (!session) return res.status(404).json({ error: 'Session not found' });

    const ips = getLocalIps();
    const requestHost = typeof req.query.host === 'string' && req.query.host ? req.query.host : null;
    const baseHost = requestHost || `${ips[0]?.address || '127.0.0.1'}:${actualHttpPort}`;
    const protocol = req.query.proto === 'https' ? 'https' : 'http';

    const clientUrl = `${protocol}://${baseHost}/?mode=client&session=${encodeURIComponent(session.id)}`;
    const selectedUrl = `${protocol}://${baseHost}/?mode=client&session=${encodeURIComponent(session.id)}&tab=selected`;
    const zipUrl = `${protocol}://${baseHost}/api/sessions/${encodeURIComponent(session.id)}/download-zip?scope=hearted`;

    const [clientQrDataUrl, selectedQrDataUrl, zipQrDataUrl] = await Promise.all([
      QRCode.toDataURL(clientUrl, { margin: 2, width: 420, color: { dark: '#1a110e', light: '#ffffff' } }),
      QRCode.toDataURL(selectedUrl, { margin: 2, width: 420, color: { dark: '#1a110e', light: '#ffffff' } }),
      QRCode.toDataURL(zipUrl, { margin: 2, width: 420, color: { dark: '#1a110e', light: '#ffffff' } }),
    ]);

    let wifiQrDataUrl = null;
    const { ssid, password, security } = store.state.wifiConfig;
    if (ssid) {
      const escapedSsid = ssid.replace(/([\\;,:"])/g, '\\$1');
      const escapedPass = password.replace(/([\\;,:"])/g, '\\$1');
      const wifiPayload = password
        ? `WIFI:T:${security || 'WPA'};S:${escapedSsid};P:${escapedPass};;`
        : `WIFI:T:nopass;S:${escapedSsid};;`;
      wifiQrDataUrl = await QRCode.toDataURL(wifiPayload, { margin: 2, width: 320 });
    }

    return res.json({
      clientUrl,
      selectedUrl,
      zipUrl,
      clientQrDataUrl,
      selectedQrDataUrl,
      zipQrDataUrl,
      wifiQrDataUrl,
      wifiConfig: store.state.wifiConfig,
    });
  });

  app.post('/api/wifi-config', (req, res) => {
    const updated = store.updateWifiConfig(req.body || {});
    res.json(updated);
  });

  // Custom presets API
  app.get('/api/presets', (req, res) => {
    res.json({ presets: store.customPresets });
  });

  app.post('/api/presets', async (req, res) => {
    const preset = req.body;
    if (!preset || !preset.id || !preset.name || !preset.params) {
      return res.status(400).json({ error: 'Invalid preset payload' });
    }
    const list = await store.saveCustomPreset(preset);
    return res.status(201).json({ presets: list });
  });

  app.delete('/api/presets/:id', async (req, res) => {
    const list = await store.deleteCustomPreset(req.params.id);
    return res.json({ presets: list });
  });

  // Serve built client PWA if available
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/media/') || req.path.startsWith('/ws')) {
        return next();
      }
      return res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  let actualHttpPort = port;
  await new Promise((resolve, reject) => {
    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE' && port !== 0) {
        server.listen(0, '0.0.0.0');
      } else {
        reject(err);
      }
    });
    server.listen(port, '0.0.0.0', () => {
      const addr = server.address();
      actualHttpPort = typeof addr === 'object' && addr ? addr.port : port;
      resolve();
    });
  });

  const close = async () => {
    if (watchTimer) clearInterval(watchTimer);
    if (fsWatcher) fsWatcher.close();
    await ftpServer.stop();
    wss.close();
    await new Promise((resolve) => server.close(() => resolve()));
  };

  return {
    app,
    server,
    store,
    port: actualHttpPort,
    ftpPort: actualFtpPort,
    incomingDir,
    close,
  };
}

// Run directly when executed via `node server/index.js`
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const instance = await createAppServer();
  const ips = getLocalIps();
  const bestIp = ips[0]?.address || '127.0.0.1';
  console.log('\n==================================================');
  console.log('📸 DucBa Snap - Mobile Tether & Instant Client QR');
  console.log('==================================================');
  console.log(`🌐 Mở trên điện thoại: http://${bestIp}:${instance.port}`);
  console.log(`💻 Mở trên máy này  : http://localhost:${instance.port}`);
  console.log(`📡 Camera FTP Server: ftp://${bestIp}:${instance.ftpPort} (user: camera / pass: 1234)`);
  console.log(`📂 Thư mục nhận USB : ${instance.incomingDir}`);
  console.log('==================================================\n');
}

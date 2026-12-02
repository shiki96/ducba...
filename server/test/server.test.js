import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAppServer } from '../index.js';

// Minimal valid 1x1 JPEG bytes for testing upload/FTP/ZIP pipelines
const TINY_JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x08, 0x06, 0x06, 0x07, 0x06, 0x05, 0x08,
  0x07, 0x07, 0x07, 0x09, 0x09, 0x08, 0x0a, 0x0c, 0x14, 0x0d, 0x0c, 0x0b, 0x0b, 0x0c, 0x19, 0x12,
  0x13, 0x0f, 0x14, 0x1d, 0x1a, 0x1f, 0x1e, 0x1d, 0x1a, 0x1c, 0x1c, 0x20, 0x24, 0x2e, 0x27, 0x20,
  0x22, 0x2c, 0x23, 0x1c, 0x1c, 0x28, 0x37, 0x29, 0x2c, 0x30, 0x31, 0x34, 0x34, 0x34, 0x1f, 0x27,
  0x39, 0x3d, 0x38, 0x32, 0x3c, 0x2e, 0x33, 0x34, 0x32, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01,
  0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00, 0x14, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x09, 0xff, 0xc4, 0x00, 0x14,
  0x10, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x7f, 0xa0, 0xff, 0xd9,
]);

async function sendFtpPhoto(port, filename, dataBuffer) {
  return new Promise((resolve, reject) => {
    const client = net.createConnection(port, '127.0.0.1');
    let stage = 0;
    let buf = '';

    const next = (cmd) => client.write(`${cmd}\r\n`);

    client.on('error', reject);
    client.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      const lines = buf.split('\r\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        if (!line) continue;
        if (stage === 0 && line.startsWith('220')) {
          stage = 1;
          next('USER camera');
        } else if (stage === 1 && line.startsWith('331')) {
          stage = 2;
          next('PASS 1234');
        } else if (stage === 2 && line.startsWith('230')) {
          stage = 3;
          next('TYPE I');
        } else if (stage === 3 && line.startsWith('200')) {
          stage = 4;
          next('PASV');
        } else if (stage === 4 && line.startsWith('227')) {
          const match = line.match(/\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)/);
          assert.ok(match, `Expected PASV port in ${line}`);
          const dataPort = (Number(match[5]) << 8) + Number(match[6]);
          stage = 5;
          const dataSock = net.createConnection(dataPort, '127.0.0.1', () => {
            next(`STOR ${filename}`);
            dataSock.end(dataBuffer);
          });
          dataSock.on('error', reject);
        } else if (stage === 5 && line.startsWith('226')) {
          stage = 6;
          next('QUIT');
        } else if (stage === 6 && line.startsWith('221')) {
          client.end();
          resolve();
        }
      }
    });
  });
}

test('End-to-end camera FTP -> publish edit -> client heart -> QR & ZIP', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ducba-test-'));
  const appSrv = await createAppServer({
    port: 0,
    ftpPort: 0,
    dataDir: tmpDir,
    enableWatch: false,
  });

  try {
    const baseUrl = `http://127.0.0.1:${appSrv.port}`;

    // 1. Health check
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.ftpPort, appSrv.ftpPort);

    // 2. Simulate wireless camera FTP upload
    await sendFtpPhoto(appSrv.ftpPort, 'DSC00123.JPG', TINY_JPEG);

    // 3. Check active session has the raw photo
    const sessRes = await fetch(`${baseUrl}/api/sessions/${health.activeSessionId}`);
    const session = await sessRes.json();
    assert.equal(session.photos.length, 1);
    const photo = session.photos[0];
    assert.equal(photo.source, 'ftp');
    assert.equal(photo.published, false);

    // 4. Photographer publishes edited image
    const form = new FormData();
    form.append('edited', new Blob([TINY_JPEG], { type: 'image/jpeg' }), 'edited.jpg');
    form.append('presetId', 'ducba-morning');
    form.append('editParams', JSON.stringify({ skinSmooth: 50 }));

    const pubRes = await fetch(`${baseUrl}/api/sessions/${session.id}/photos/${photo.id}/publish`, {
      method: 'POST',
      body: form,
    });
    assert.equal(pubRes.status, 200);
    const published = await pubRes.json();
    assert.equal(published.published, true);
    assert.equal(published.presetId, 'ducba-morning');

    // 5. Client toggles heart
    const heartRes = await fetch(`${baseUrl}/api/sessions/${session.id}/photos/${photo.id}/heart`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hearted: true }),
    });
    assert.equal(heartRes.status, 200);
    const hearted = await heartRes.json();
    assert.equal(hearted.hearted, true);

    // 6. Configure Wi-Fi QR & fetch QR codes
    await fetch(`${baseUrl}/api/wifi-config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ssid: 'SamsungA73_Photo', password: 'ducba2026' }),
    });
    const qrRes = await fetch(`${baseUrl}/api/sessions/${session.id}/qr`);
    assert.equal(qrRes.status, 200);
    const qr = await qrRes.json();
    assert.ok(qr.clientQrDataUrl.startsWith('data:image/png;base64,'));
    assert.ok(qr.zipQrDataUrl.startsWith('data:image/png;base64,'));
    assert.ok(qr.wifiQrDataUrl.startsWith('data:image/png;base64,'));

    // 7. Download hearted ZIP
    const zipRes = await fetch(`${baseUrl}/api/sessions/${session.id}/download-zip?scope=hearted`);
    assert.equal(zipRes.status, 200);
    assert.equal(zipRes.headers.get('content-type'), 'application/zip');
    const zipBuf = Buffer.from(await zipRes.arrayBuffer());
    assert.equal(zipBuf[0], 0x50); // 'P'
    assert.equal(zipBuf[1], 0x4b); // 'K'
  } finally {
    await appSrv.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

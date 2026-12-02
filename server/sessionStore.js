import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

/**
 * Persists photography sessions, incoming/edited photo metadata,
 * client heart selections, and custom user filters to disk.
 */
export class SessionStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.sessionsFile = path.join(dataDir, 'sessions.json');
    this.presetsFile = path.join(dataDir, 'custom-presets.json');
    this.state = {
      activeSessionId: 'ducba-live',
      sessions: {},
      wifiConfig: {
        ssid: '',
        password: '',
        security: 'WPA',
      },
    };
    this.customPresets = [];
    this._saveTimer = null;
  }

  async init() {
    await fs.mkdir(this.dataDir, { recursive: true });
    try {
      const raw = await fs.readFile(this.sessionsFile, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        this.state = {
          activeSessionId: parsed.activeSessionId || 'ducba-live',
          sessions: parsed.sessions || {},
          wifiConfig: parsed.wifiConfig || { ssid: '', password: '', security: 'WPA' },
        };
      }
    } catch {
      // Fresh store
    }

    if (!this.state.sessions[this.state.activeSessionId]) {
      await this.createSession({
        id: this.state.activeSessionId,
        name: 'Nhà Thờ Đức Bà - Phiên chính',
        setActive: true,
      });
    } else {
      await this.ensureSessionDirs(this.state.activeSessionId);
    }

    try {
      const rawPresets = await fs.readFile(this.presetsFile, 'utf-8');
      const parsedPresets = JSON.parse(rawPresets);
      if (Array.isArray(parsedPresets)) {
        this.customPresets = parsedPresets;
      }
    } catch {
      this.customPresets = [];
    }
  }

  getSessionDirs(sessionId) {
    const base = path.join(this.dataDir, 'sessions', sessionId);
    return {
      base,
      raw: path.join(base, 'raw'),
      edited: path.join(base, 'edited'),
    };
  }

  async ensureSessionDirs(sessionId) {
    const dirs = this.getSessionDirs(sessionId);
    await fs.mkdir(dirs.raw, { recursive: true });
    await fs.mkdir(dirs.edited, { recursive: true });
    return dirs;
  }

  scheduleSave() {
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      this.saveNow().catch((err) => console.error('Save error:', err));
    }, 150);
  }

  async saveNow() {
    await fs.mkdir(this.dataDir, { recursive: true });
    await fs.writeFile(this.sessionsFile, JSON.stringify(this.state, null, 2), 'utf-8');
  }

  async createSession({ id, name, setActive = true } = {}) {
    const sessionId = id || `ducba-${crypto.randomBytes(3).toString('hex')}`;
    const session = {
      id: sessionId,
      name: name || `Khách ${new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`,
      createdAt: Date.now(),
      clientDone: false,
      photos: [],
    };
    this.state.sessions[sessionId] = session;
    if (setActive) {
      this.state.activeSessionId = sessionId;
    }
    await this.ensureSessionDirs(sessionId);
    await this.saveNow();
    return session;
  }

  getActiveSession() {
    return this.state.sessions[this.state.activeSessionId];
  }

  getSession(sessionId) {
    return this.state.sessions[sessionId] || null;
  }

  listSessions() {
    return Object.values(this.state.sessions).sort((a, b) => b.createdAt - a.createdAt);
  }

  setActiveSession(sessionId) {
    if (!this.state.sessions[sessionId]) return null;
    this.state.activeSessionId = sessionId;
    this.scheduleSave();
    return this.state.sessions[sessionId];
  }

  async addRawPhoto(sessionId, { filename, source = 'upload' }) {
    const session = this.getSession(sessionId);
    if (!session) throw new Error(`Session not found: ${sessionId}`);
    const id = crypto.randomBytes(6).toString('hex');
    const photo = {
      id,
      filename,
      rawUrl: `/media/${sessionId}/raw/${encodeURIComponent(filename)}`,
      editedUrl: null,
      editedFilename: null,
      published: false,
      hearted: false,
      heartedAt: null,
      presetId: null,
      editParams: null,
      source,
      createdAt: Date.now(),
    };
    session.photos.unshift(photo);
    this.scheduleSave();
    return photo;
  }

  publishEditedPhoto(sessionId, photoId, { editedFilename, presetId, editParams }) {
    const session = this.getSession(sessionId);
    if (!session) return null;
    const photo = session.photos.find((p) => p.id === photoId);
    if (!photo) return null;
    photo.editedFilename = editedFilename;
    photo.editedUrl = `/media/${sessionId}/edited/${encodeURIComponent(editedFilename)}?v=${Date.now()}`;
    photo.published = true;
    photo.presetId = presetId || null;
    photo.editParams = editParams || null;
    this.scheduleSave();
    return photo;
  }

  toggleHeart(sessionId, photoId, forcedValue) {
    const session = this.getSession(sessionId);
    if (!session) return null;
    const photo = session.photos.find((p) => p.id === photoId);
    if (!photo) return null;
    photo.hearted = typeof forcedValue === 'boolean' ? forcedValue : !photo.hearted;
    photo.heartedAt = photo.hearted ? Date.now() : null;
    this.scheduleSave();
    return photo;
  }

  markClientDone(sessionId, done = true) {
    const session = this.getSession(sessionId);
    if (!session) return null;
    session.clientDone = Boolean(done);
    this.scheduleSave();
    return session;
  }

  async deletePhoto(sessionId, photoId) {
    const session = this.getSession(sessionId);
    if (!session) return false;
    const idx = session.photos.findIndex((p) => p.id === photoId);
    if (idx === -1) return false;
    const [removed] = session.photos.splice(idx, 1);
    const dirs = this.getSessionDirs(sessionId);
    if (removed.filename) {
      await fs.rm(path.join(dirs.raw, removed.filename), { force: true }).catch(() => {});
    }
    if (removed.editedFilename) {
      await fs.rm(path.join(dirs.edited, removed.editedFilename), { force: true }).catch(() => {});
    }
    this.scheduleSave();
    return true;
  }

  updateWifiConfig(config) {
    this.state.wifiConfig = {
      ssid: String(config.ssid || '').trim(),
      password: String(config.password || ''),
      security: config.security || 'WPA',
    };
    this.scheduleSave();
    return this.state.wifiConfig;
  }

  async saveCustomPreset(preset) {
    const existingIdx = this.customPresets.findIndex((p) => p.id === preset.id);
    if (existingIdx >= 0) {
      this.customPresets[existingIdx] = preset;
    } else {
      this.customPresets.push(preset);
    }
    await fs.writeFile(this.presetsFile, JSON.stringify(this.customPresets, null, 2), 'utf-8');
    return this.customPresets;
  }

  async deleteCustomPreset(presetId) {
    this.customPresets = this.customPresets.filter((p) => p.id !== presetId);
    await fs.writeFile(this.presetsFile, JSON.stringify(this.customPresets, null, 2), 'utf-8');
    return this.customPresets;
  }
}

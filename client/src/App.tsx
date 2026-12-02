import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DUCBA_PRESETS } from './presets/ducbaPresets';
import { EditParams, HealthInfo, PhotoItem, Preset, SessionInfo } from './types';
import { PhotographerView } from './components/PhotographerView';
import { ClientGalleryView } from './components/ClientGalleryView';
import { ConnectionModal } from './components/ConnectionModal';
import { QrShareModal } from './components/QrShareModal';
import { renderEditedJpegBlob } from './engine/webglEditor';

export const App: React.FC = () => {
  const urlParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const initialMode = urlParams.get('mode') === 'client' ? 'client' : 'studio';
  const dedicatedSessionId = urlParams.get('session');
  const initialClientTab = urlParams.get('tab') === 'selected' ? 'selected' : 'all';

  const [mode, setMode] = useState<'studio' | 'client'>(initialMode);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>(dedicatedSessionId || 'ducba-live');
  const [customPresets, setCustomPresets] = useState<Preset[]>([]);
  const [activePreset, setActivePreset] = useState<Preset>(DUCBA_PRESETS[0]);
  const [params, setParams] = useState<EditParams>({ ...DUCBA_PRESETS[0].params });
  const [autoPublish, setAutoPublish] = useState<boolean>(false);

  const [showConnectModal, setShowConnectModal] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [clientDoneBanner, setClientDoneBanner] = useState<number | null>(null);

  // USB / OTG Folder Watcher state
  const [watchingFolder, setWatchingFolder] = useState(false);
  const watchTimerRef = useRef<number | null>(null);
  const seenFilesRef = useRef<Set<string>>(new Set());

  const autoPublishRef = useRef(autoPublish);
  autoPublishRef.current = autoPublish;
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const activePresetRef = useRef(activePreset);
  activePresetRef.current = activePreset;

  const allPresets = useMemo(() => [...DUCBA_PRESETS, ...customPresets], [customPresets]);

  const activeSession = useMemo(() => {
    return (
      sessions.find((s) => s.id === activeSessionId) || {
        id: activeSessionId,
        name: 'Nhà Thờ Đức Bà',
        createdAt: Date.now(),
        clientDone: false,
        photos: [],
      }
    );
  }, [sessions, activeSessionId]);

  const refreshAll = useCallback(async () => {
    const [hRes, sRes, pRes] = await Promise.all([
      fetch('/api/health').then((r) => r.json()),
      fetch('/api/sessions').then((r) => r.json()),
      fetch('/api/presets').then((r) => r.json()),
    ]);
    setHealth(hRes);
    setSessions(sRes.sessions || []);
    if (!dedicatedSessionId && sRes.activeSessionId) {
      setActiveSessionId(sRes.activeSessionId);
    }
    setCustomPresets(pRes.presets || []);
  }, [dedicatedSessionId]);

  useEffect(() => {
    refreshAll().catch(() => {});
  }, [refreshAll]);

  const upsertPhotoInState = useCallback((sessionId: string, photo: PhotoItem) => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        const exists = s.photos.some((p) => p.id === photo.id);
        return {
          ...s,
          photos: exists
            ? s.photos.map((p) => (p.id === photo.id ? photo : p))
            : [photo, ...s.photos],
        };
      }),
    );
  }, []);

  // Real-time WebSocket sync
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let disposed = false;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      ws.onmessage = async (ev) => {
        try {
          const { event, payload } = JSON.parse(ev.data);
          if (event === 'photo:raw') {
            upsertPhotoInState(payload.sessionId, payload.photo);
            if (autoPublishRef.current && mode === 'studio') {
              try {
                const blob = await renderEditedJpegBlob(payload.photo.rawUrl, paramsRef.current, 3200, 0.92);
                const form = new FormData();
                form.append('edited', blob, 'edited.jpg');
                form.append('presetId', activePresetRef.current.id);
                form.append('editParams', JSON.stringify(paramsRef.current));
                const res = await fetch(
                  `/api/sessions/${encodeURIComponent(payload.sessionId)}/photos/${encodeURIComponent(payload.photo.id)}/publish`,
                  { method: 'POST', body: form },
                );
                if (res.ok) {
                  const updated = await res.json();
                  upsertPhotoInState(payload.sessionId, updated);
                }
              } catch {
                // Keep raw queued if auto-publish failed
              }
            }
          } else if (event === 'photo:published' || event === 'photo:hearted') {
            upsertPhotoInState(payload.sessionId, payload.photo);
          } else if (event === 'photo:deleted') {
            setSessions((prev) =>
              prev.map((s) =>
                s.id === payload.sessionId
                  ? { ...s, photos: s.photos.filter((p) => p.id !== payload.photoId) }
                  : s,
              ),
            );
          } else if (event === 'session:changed') {
            if (!dedicatedSessionId) {
              setActiveSessionId(payload.activeSessionId);
              setSessions((prev) =>
                prev.some((s) => s.id === payload.session.id)
                  ? prev
                  : [payload.session, ...prev],
              );
            }
          } else if (event === 'session:done') {
            if (payload.clientDone && mode === 'studio') {
              setClientDoneBanner(payload.heartedCount);
            }
          }
        } catch {
          // Ignore malformed ws messages
        }
      };
      ws.onclose = () => {
        if (!disposed) {
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [dedicatedSessionId, mode, upsertPhotoInState]);

  const handleUploadFiles = async (files: FileList | File[], source: 'usb' | 'upload') => {
    const form = new FormData();
    form.append('source', source);
    for (const f of Array.from(files)) {
      form.append('photos', f, f.name);
    }
    const res = await fetch(`/api/sessions/${encodeURIComponent(activeSession.id)}/upload-raw`, {
      method: 'POST',
      body: form,
    });
    if (res.ok) {
      const data = await res.json();
      for (const photo of data.added || []) {
        upsertPhotoInState(activeSession.id, photo);
      }
    }
  };

  const handleStartFolderWatch = async () => {
    const picker = (window as unknown as {
      showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle>;
    }).showDirectoryPicker;
    if (!picker) return;

    try {
      const dirHandle = await picker();
      seenFilesRef.current.clear();
      // Record initial files or import latest? We'll record existing and watch new shots!
      for await (const [name] of (dirHandle as unknown as AsyncIterable<[string, FileSystemHandle]>)) {
        seenFilesRef.current.add(name);
      }
      setWatchingFolder(true);

      watchTimerRef.current = window.setInterval(async () => {
        try {
          const newFiles: File[] = [];
          for await (const [name, handle] of (dirHandle as unknown as AsyncIterable<[string, FileSystemHandle]>)) {
            if (handle.kind !== 'file') continue;
            if (!/\.(jpe?g|png|webp)$/i.test(name)) continue;
            if (seenFilesRef.current.has(name)) continue;
            seenFilesRef.current.add(name);
            const file = await (handle as FileSystemFileHandle).getFile();
            if (file.size > 0) newFiles.push(file);
          }
          if (newFiles.length > 0) {
            await handleUploadFiles(newFiles, 'usb');
          }
        } catch {
          // Ignore transient lock
        }
      }, 1500);
    } catch {
      // User cancelled picker
    }
  };

  const handleStopFolderWatch = () => {
    if (watchTimerRef.current) {
      clearInterval(watchTimerRef.current);
      watchTimerRef.current = null;
    }
    setWatchingFolder(false);
  };

  const handleSelectPreset = (preset: Preset) => {
    setActivePreset(preset);
    setParams({ ...preset.params });
  };

  const handleSaveCustomPreset = async (name: string) => {
    const newPreset: Preset = {
      id: `custom-${Date.now()}`,
      name,
      subtitle: 'Bộ lọc tự chỉnh',
      badge: 'Riêng',
      swatch: ['#d96b43', '#ffb563'],
      isCustom: true,
      params: { ...params },
    };
    const res = await fetch('/api/presets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newPreset),
    });
    if (res.ok) {
      const data = await res.json();
      setCustomPresets(data.presets || []);
      setActivePreset(newPreset);
    }
  };

  const handleDeleteCustomPreset = async (id: string) => {
    const res = await fetch(`/api/presets/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json();
      setCustomPresets(data.presets || []);
    }
  };

  const handleCreateSession = async () => {
    const count = sessions.length + 1;
    const res = await fetch('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: `Đức Bà · Khách ${count}` }),
    });
    if (res.ok) {
      const created: SessionInfo = await res.json();
      setSessions((prev) => [created, ...prev]);
      setActiveSessionId(created.id);
    }
  };

  const handleSelectSession = async (id: string) => {
    const res = await fetch(`/api/sessions/${encodeURIComponent(id)}/activate`, {
      method: 'POST',
    });
    if (res.ok) {
      setActiveSessionId(id);
    }
  };

  const handleDeletePhoto = async (photoId: string) => {
    await fetch(`/api/sessions/${encodeURIComponent(activeSession.id)}/photos/${encodeURIComponent(photoId)}`, {
      method: 'DELETE',
    });
    setSessions((prev) =>
      prev.map((s) =>
        s.id === activeSession.id
          ? { ...s, photos: s.photos.filter((p) => p.id !== photoId) }
          : s,
      ),
    );
  };

  const handleToggleHeart = async (photoId: string, nextValue: boolean) => {
    const res = await fetch(
      `/api/sessions/${encodeURIComponent(activeSession.id)}/photos/${encodeURIComponent(photoId)}/heart`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hearted: nextValue }),
      },
    );
    if (res.ok) {
      const updated = await res.json();
      upsertPhotoInState(activeSession.id, updated);
    }
  };

  return (
    <div className="h-[100dvh] w-full max-w-xl mx-auto flex flex-col bg-[#120d0b] relative overflow-hidden sm:border-x sm:border-white/10">
      {clientDoneBanner !== null && mode === 'studio' && (
        <div className="bg-rose-600 text-white px-3 py-2 text-xs font-bold flex items-center justify-between gap-2 z-40">
          <span>❤️ Khách vừa chọn xong {clientDoneBanner} tấm!</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setClientDoneBanner(null);
                setShowQrModal(true);
              }}
              className="px-2.5 py-1 rounded-lg bg-white text-rose-700 font-extrabold"
            >
              Hiện QR tải
            </button>
            <button
              type="button"
              onClick={() => setClientDoneBanner(null)}
              className="opacity-80 hover:opacity-100"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {mode === 'studio' ? (
        <PhotographerView
          session={activeSession}
          sessions={sessions}
          health={health}
          presets={allPresets}
          activePreset={activePreset}
          params={params}
          autoPublish={autoPublish}
          onSelectPreset={handleSelectPreset}
          onChangeParams={setParams}
          onSaveCustomPreset={handleSaveCustomPreset}
          onDeleteCustomPreset={handleDeleteCustomPreset}
          onOpenConnect={() => setShowConnectModal(true)}
          onOpenQr={() => setShowQrModal(true)}
          onSwitchToClient={() => setMode('client')}
          onCreateSession={handleCreateSession}
          onSelectSession={handleSelectSession}
          onUploadFiles={handleUploadFiles}
          onPhotoPublished={(updated) => upsertPhotoInState(activeSession.id, updated)}
          onDeletePhoto={handleDeletePhoto}
        />
      ) : (
        <ClientGalleryView
          session={activeSession}
          health={health}
          isDedicatedClientLink={initialMode === 'client'}
          initialTab={initialClientTab}
          onToggleHeart={handleToggleHeart}
          onBackToStudio={() => setMode('studio')}
        />
      )}

      <ConnectionModal
        open={showConnectModal}
        onClose={() => setShowConnectModal(false)}
        health={health}
        autoPublish={autoPublish}
        onToggleAutoPublish={setAutoPublish}
        onUploadFiles={handleUploadFiles}
        watchingFolder={watchingFolder}
        onStartFolderWatch={handleStartFolderWatch}
        onStopFolderWatch={handleStopFolderWatch}
      />

      <QrShareModal
        open={showQrModal}
        onClose={() => setShowQrModal(false)}
        session={activeSession}
        health={health}
        onSwitchToClientMode={() => setMode('client')}
        onWifiUpdated={() => refreshAll()}
      />
    </div>
  );
};

export default App;

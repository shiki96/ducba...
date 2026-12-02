import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  QrCode,
  Wifi,
  Send,
  Sparkles,
  Plus,
  Heart,
  Eye,
  Trash2,
  Upload,
  Check,
  Users,
  Layers,
} from 'lucide-react';
import { EditParams, HealthInfo, PhotoItem, Preset, SessionInfo } from '../types';
import { WebGLPhotoEngine, loadImage, renderEditedJpegBlob } from '../engine/webglEditor';
import { EditorPanel } from './EditorPanel';
import { generateDemoPortraitBlob } from '../utils/demoPhoto';

interface PhotographerViewProps {
  session: SessionInfo;
  sessions: SessionInfo[];
  health: HealthInfo | null;
  presets: Preset[];
  activePreset: Preset;
  params: EditParams;
  autoPublish: boolean;
  onSelectPreset: (preset: Preset) => void;
  onChangeParams: (next: EditParams) => void;
  onSaveCustomPreset: (name: string) => Promise<void>;
  onDeleteCustomPreset: (id: string) => Promise<void>;
  onOpenConnect: () => void;
  onOpenQr: () => void;
  onSwitchToClient: () => void;
  onCreateSession: () => Promise<void>;
  onSelectSession: (id: string) => Promise<void>;
  onUploadFiles: (files: FileList | File[], source: 'usb' | 'upload') => Promise<void>;
  onPhotoPublished: (updated: PhotoItem) => void;
  onDeletePhoto: (photoId: string) => Promise<void>;
}

export const PhotographerView: React.FC<PhotographerViewProps> = ({
  session,
  sessions,
  health,
  presets,
  activePreset,
  params,
  autoPublish,
  onSelectPreset,
  onChangeParams,
  onSaveCustomPreset,
  onDeleteCustomPreset,
  onOpenConnect,
  onOpenQr,
  onSwitchToClient,
  onCreateSession,
  onSelectSession,
  onUploadFiles,
  onPhotoPublished,
  onDeletePhoto,
}) => {
  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null);
  const [comparingRaw, setComparingRaw] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [batchProgress, setBatchProgress] = useState<string | null>(null);
  const [shootingDemo, setShootingDemo] = useState(false);
  const [demoVariant, setDemoVariant] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<WebGLPhotoEngine | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const loadedUrlRef = useRef<string | null>(null);

  const activePhoto =
    session.photos.find((p) => p.id === selectedPhotoId) || session.photos[0] || null;

  const publishedCount = session.photos.filter((p) => p.published).length;
  const heartedCount = session.photos.filter((p) => p.published && p.hearted).length;
  const unpublishedCount = session.photos.filter((p) => !p.published).length;

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  // Keep selectedPhotoId pinned to newest photo when first photo arrives
  useEffect(() => {
    if (!selectedPhotoId && session.photos.length > 0) {
      setSelectedPhotoId(session.photos[0].id);
    } else if (selectedPhotoId && !session.photos.some((p) => p.id === selectedPhotoId)) {
      setSelectedPhotoId(session.photos[0]?.id || null);
    }
  }, [session.photos, selectedPhotoId]);

  // Initialize WebGL2 engine
  useEffect(() => {
    if (!canvasRef.current) return;
    const engine = new WebGLPhotoEngine(canvasRef.current);
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [activePhoto?.id]);

  // Load raw image into WebGL2 texture when activePhoto changes
  useEffect(() => {
    if (!activePhoto || !engineRef.current) return;
    let cancelled = false;
    if (loadedUrlRef.current === activePhoto.rawUrl && loadedImageRef.current) {
      engineRef.current.setImage(loadedImageRef.current, 1600);
      engineRef.current.render(
        comparingRaw ? presets.find((p) => p.id === 'original')?.params || params : params,
        loadedImageRef.current,
      );
      return;
    }

    loadImage(activePhoto.rawUrl)
      .then((img) => {
        if (cancelled || !engineRef.current) return;
        loadedImageRef.current = img;
        loadedUrlRef.current = activePhoto.rawUrl;
        engineRef.current.setImage(img, 1600);
        engineRef.current.render(params, img);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [activePhoto?.id, activePhoto?.rawUrl]);

  // Re-render smoothly at 120Hz whenever sliders or before/after compare change
  useEffect(() => {
    if (!engineRef.current || !loadedImageRef.current) return;
    const rawParams = presets.find((p) => p.id === 'original')?.params || params;
    engineRef.current.render(comparingRaw ? rawParams : params, loadedImageRef.current);
  }, [params, comparingRaw, presets]);

  const publishSinglePhoto = async (photo: PhotoItem) => {
    const blob = await renderEditedJpegBlob(photo.rawUrl, params, 3200, 0.92);
    const form = new FormData();
    form.append('edited', blob, 'edited.jpg');
    form.append('presetId', activePreset.id);
    form.append('editParams', JSON.stringify(params));

    const res = await fetch(
      `/api/sessions/${encodeURIComponent(session.id)}/photos/${encodeURIComponent(photo.id)}/publish`,
      { method: 'POST', body: form },
    );
    if (!res.ok) throw new Error('Publish failed');
    const updated: PhotoItem = await res.json();
    onPhotoPublished(updated);
    return updated;
  };

  const handlePublishCurrent = async () => {
    if (!activePhoto || publishing) return;
    setPublishing(true);
    try {
      await publishSinglePhoto(activePhoto);
      showToast('Đã đẩy ảnh đẹp lên cho khách lựa!');
    } catch {
      showToast('Lỗi khi xuất ảnh');
    } finally {
      setPublishing(false);
    }
  };

  const handleBatchPublish = async () => {
    const pending = session.photos.filter((p) => !p.published);
    if (pending.length === 0 || publishing) return;
    setPublishing(true);
    try {
      for (let i = 0; i < pending.length; i += 1) {
        setBatchProgress(`${i + 1}/${pending.length}`);
        await publishSinglePhoto(pending[i]);
      }
      showToast(`Đã chỉnh & đẩy ${pending.length} ảnh lên cho khách!`);
    } finally {
      setBatchProgress(null);
      setPublishing(false);
    }
  };

  const handleDemoShot = async () => {
    if (shootingDemo) return;
    setShootingDemo(true);
    try {
      const blob = await generateDemoPortraitBlob(demoVariant);
      setDemoVariant((v) => v + 1);
      const file = new File([blob], `DUCBA_${Date.now()}.jpg`, { type: 'image/jpeg' });
      await onUploadFiles([file], 'upload');
      showToast('Đã nhận ảnh mẫu từ máy ảnh!');
    } finally {
      setShootingDemo(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#120d0b] text-[#faf3ee]">
      {/* Top Studio Bar */}
      <header className="px-3 pt-2.5 pb-2 flex items-center justify-between gap-2 border-b border-white/10 bg-[#18110e]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#d96b43] to-[#7c2d1b] flex items-center justify-center shrink-0 shadow">
            <Camera className="w-4 h-4 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <select
                value={session.id}
                onChange={(e) => onSelectSession(e.target.value)}
                className="bg-transparent text-xs font-bold text-[#faf3ee] focus:outline-none truncate max-w-[140px]"
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id} className="bg-[#1a120f]">
                    {s.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={onCreateSession}
                title="Tạo phiên khách mới"
                className="p-1 rounded-lg bg-white/10 hover:bg-white/15 text-[#ffb563]"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="text-[10px] text-[#b49d92] flex items-center gap-2">
              <span>{publishedCount} đã đẩy</span>
              <span className="text-rose-400 font-semibold">❤️ {heartedCount} tim</span>
              {autoPublish && (
                <span className="text-emerald-400 font-semibold">· Auto</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenConnect}
            className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center gap-1.5"
          >
            <Wifi className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden xs:inline">Máy ảnh</span>
          </button>

          <button
            type="button"
            onClick={onSwitchToClient}
            className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center gap-1"
            title="Chuyển sang giao diện Khách lựa ảnh"
          >
            <Users className="w-3.5 h-3.5 text-[#ffb563]" />
            <span>Khách</span>
          </button>

          <button
            type="button"
            onClick={onOpenQr}
            className="px-2.5 py-1.5 rounded-xl bg-[#d96b43] text-white text-xs font-bold flex items-center gap-1 shadow"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>QR</span>
          </button>
        </div>
      </header>

      {/* Main Preview Canvas */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center bg-[#0d0908] p-2 overflow-hidden">
        {activePhoto ? (
          <>
            <canvas
              ref={canvasRef}
              className="max-w-full max-h-full object-contain rounded-xl shadow-2xl"
            />

            {/* Floating top-left status badge */}
            <div className="absolute top-3 left-3 flex items-center gap-1.5">
              <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-black/65 backdrop-blur border border-white/10">
                {comparingRaw ? 'Ảnh gốc máy ảnh' : activePreset.name}
              </span>
              {activePhoto.hearted && (
                <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-600/90 text-white flex items-center gap-1">
                  <Heart className="w-3 h-3 fill-white" /> Khách đã tim
                </span>
              )}
              {activePhoto.published && !activePhoto.hearted && (
                <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-600/80 text-white flex items-center gap-1">
                  <Check className="w-3 h-3" /> Đã đẩy khách
                </span>
              )}
            </div>

            {/* Hold to compare + Delete */}
            <div className="absolute top-3 right-3 flex items-center gap-1.5">
              <button
                type="button"
                onPointerDown={() => setComparingRaw(true)}
                onPointerUp={() => setComparingRaw(false)}
                onPointerLeave={() => setComparingRaw(false)}
                className="px-2.5 py-1.5 rounded-full bg-black/65 backdrop-blur border border-white/15 text-[11px] font-semibold flex items-center gap-1 select-none active:bg-white/20"
              >
                <Eye className="w-3.5 h-3.5 text-[#ffb563]" />
                Giữ xem gốc
              </button>
              <button
                type="button"
                onClick={() => onDeletePhoto(activePhoto.id)}
                className="p-1.5 rounded-full bg-black/65 backdrop-blur border border-white/15 text-[#d7c3b8] hover:text-rose-400"
                title="Xóa ảnh"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        ) : (
          <div className="text-center max-w-xs space-y-3 p-5 rounded-3xl bg-white/[0.03] border border-white/10">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#d96b43]/20 flex items-center justify-center">
              <Sparkles className="w-7 h-7 text-[#ffb563]" />
            </div>
            <h3 className="font-bold text-base">Sẵn sàng nhận ảnh từ máy ảnh</h3>
            <p className="text-xs text-[#baa499] leading-relaxed">
              Kết nối Wi-Fi FTP ({health?.preferredIp || '...'}:{health?.ftpPort || 2121}), cắm cáp USB-C OTG, hoặc chụp thử ảnh mẫu Nhà Thờ Đức Bà ngay:
            </p>
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={handleDemoShot}
                disabled={shootingDemo}
                className="w-full py-2.5 rounded-xl bg-[#d96b43] text-white text-xs font-bold flex items-center justify-center gap-2"
              >
                <Camera className="w-4 h-4" />
                {shootingDemo ? 'Đang chụp...' : 'Chụp thử ảnh Đức Bà (Demo)'}
              </button>
              <button
                type="button"
                onClick={onOpenConnect}
                className="w-full py-2.5 rounded-xl bg-white/10 text-xs font-semibold"
              >
                Hướng dẫn kết nối Sony / Canon / Fuji / Nikon
              </button>
            </div>
          </div>
        )}

        {toast && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full bg-[#ffb563] text-[#1a110e] text-xs font-bold shadow-lg whitespace-nowrap">
            {toast}
          </div>
        )}
      </div>

      {/* Filmstrip + Quick Action Bar */}
      <div className="bg-[#16100e] border-t border-white/5 px-3 py-2 space-y-2">
        {session.photos.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            {session.photos.map((p) => {
              const isSelected = activePhoto?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPhotoId(p.id)}
                  className={`relative w-14 h-14 rounded-xl overflow-hidden shrink-0 border-2 transition ${
                    isSelected ? 'border-[#ffb563] scale-105' : 'border-transparent opacity-75'
                  }`}
                >
                  <img
                    src={p.editedUrl || p.rawUrl}
                    alt={p.filename}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                  {p.hearted && (
                    <span className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-rose-600 flex items-center justify-center">
                      <Heart className="w-2.5 h-2.5 fill-white text-white" />
                    </span>
                  )}
                  {p.published && !p.hearted && (
                    <span className="absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 flex items-center justify-center">
                      <Check className="w-2.5 h-2.5 text-white" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Primary Action Row */}
        <div className="flex items-center gap-2">
          <label className="px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0">
            <Upload className="w-4 h-4 text-[#ffb563]" />
            <span>USB/Máy</span>
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onUploadFiles(e.target.files, 'usb');
                  e.target.value = '';
                }
              }}
            />
          </label>

          <button
            type="button"
            onClick={handleDemoShot}
            disabled={shootingDemo}
            className="px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center gap-1.5 shrink-0"
            title="Giả lập 1 tấm vừa chụp từ máy ảnh"
          >
            <Camera className="w-4 h-4 text-[#ffb563]" />
            <span>Chụp thử</span>
          </button>

          {unpublishedCount > 1 && (
            <button
              type="button"
              onClick={handleBatchPublish}
              disabled={publishing}
              className="px-3 py-2.5 rounded-xl bg-[#2e1e18] border border-[#ffb563]/40 text-[#ffb563] text-xs font-bold flex items-center gap-1 shrink-0"
            >
              <Layers className="w-4 h-4" />
              <span>{batchProgress ? batchProgress : `Đẩy ${unpublishedCount}`}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handlePublishCurrent}
            disabled={!activePhoto || publishing}
            className="flex-1 py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#d96b43] to-[#c8553d] disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-lg active:scale-98"
          >
            <Send className="w-4 h-4" />
            <span>
              {publishing
                ? 'Đang xuất ảnh...'
                : activePhoto?.published
                  ? 'Cập nhật lại cho khách'
                  : 'Đẩy lên cho khách'}
            </span>
          </button>
        </div>
      </div>

      {/* Bottom Skin Smoothing & Duc Ba Filter Panel */}
      <EditorPanel
        presets={presets}
        activePresetId={activePreset.id}
        params={params}
        onSelectPreset={onSelectPreset}
        onChangeParams={onChangeParams}
        onSaveCustomPreset={onSaveCustomPreset}
        onDeleteCustomPreset={onDeleteCustomPreset}
      />
    </div>
  );
};

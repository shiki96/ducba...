import React, { useEffect, useState } from 'react';
import {
  Heart,
  Download,
  QrCode,
  CheckCircle2,
  X,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  ArrowLeft,
} from 'lucide-react';
import { HealthInfo, PhotoItem, SessionInfo } from '../types';

interface ClientGalleryViewProps {
  session: SessionInfo;
  health: HealthInfo | null;
  isDedicatedClientLink: boolean;
  initialTab?: 'all' | 'selected';
  onToggleHeart: (photoId: string, nextValue: boolean) => Promise<void>;
  onBackToStudio: () => void;
}

export const ClientGalleryView: React.FC<ClientGalleryViewProps> = ({
  session,
  health,
  isDedicatedClientLink,
  initialTab = 'all',
  onToggleHeart,
  onBackToStudio,
}) => {
  const [filterTab, setFilterTab] = useState<'all' | 'selected'>(initialTab);
  const [lightboxPhotoId, setLightboxPhotoId] = useState<string | null>(null);
  const [showDeliveryModal, setShowDeliveryModal] = useState(false);
  const [zipQrUrl, setZipQrUrl] = useState<string | null>(null);
  const [markingDone, setMarkingDone] = useState(false);

  const publishedPhotos = session.photos.filter((p) => p.published);
  const heartedPhotos = publishedPhotos.filter((p) => p.hearted);
  const displayedPhotos = filterTab === 'selected' ? heartedPhotos : publishedPhotos;

  const lightboxIdx = displayedPhotos.findIndex((p) => p.id === lightboxPhotoId);
  const lightboxPhoto: PhotoItem | null =
    lightboxIdx >= 0 ? displayedPhotos[lightboxIdx] : null;

  useEffect(() => {
    if (!showDeliveryModal) return;
    const hostParam = health ? `${health.preferredIp}:${health.port}` : window.location.host;
    fetch(`/api/sessions/${encodeURIComponent(session.id)}/qr?host=${encodeURIComponent(hostParam)}`)
      .then((r) => r.json())
      .then((d) => setZipQrUrl(d.zipQrDataUrl || null))
      .catch(() => {});
  }, [showDeliveryModal, session.id, health, heartedPhotos.length]);

  const handleFinishSelection = async () => {
    setMarkingDone(true);
    try {
      await fetch(`/api/sessions/${encodeURIComponent(session.id)}/done`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ done: true }),
      });
      setShowDeliveryModal(true);
    } finally {
      setMarkingDone(false);
    }
  };

  const zipDownloadUrl = `/api/sessions/${encodeURIComponent(session.id)}/download-zip?scope=${
    heartedPhotos.length > 0 ? 'hearted' : 'all'
  }`;

  return (
    <div className="flex flex-col h-full bg-[#120d0b] text-[#faf3ee]">
      {/* Header */}
      <header className="px-4 pt-3 pb-2.5 border-b border-white/10 bg-[#18110e] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {!isDedicatedClientLink && (
            <button
              type="button"
              onClick={onBackToStudio}
              className="p-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-[#ffb563]"
              title="Quay lại chế độ Thợ ảnh"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="font-bold text-sm truncate flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-[#ffb563] shrink-0" />
              {session.name}
            </h1>
            <p className="text-[11px] text-[#baa499]">
              Chạm ❤️ vào tấm bạn ưng để đánh dấu lấy ảnh
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowDeliveryModal(true)}
          disabled={publishedPhotos.length === 0}
          className="px-3 py-1.5 rounded-xl bg-white/10 disabled:opacity-40 text-xs font-bold flex items-center gap-1.5 shrink-0"
        >
          <QrCode className="w-4 h-4 text-[#ffb563]" />
          <span>QR Tải</span>
        </button>
      </header>

      {/* Filter Bar */}
      <div className="px-4 py-2 flex items-center gap-2 border-b border-white/5 bg-[#150f0d]">
        <button
          type="button"
          onClick={() => setFilterTab('all')}
          className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition ${
            filterTab === 'all' ? 'bg-[#d96b43] text-white' : 'bg-white/5 text-[#cbb8ae]'
          }`}
        >
          Tất cả ({publishedPhotos.length})
        </button>
        <button
          type="button"
          onClick={() => setFilterTab('selected')}
          className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition flex items-center gap-1.5 ${
            filterTab === 'selected' ? 'bg-rose-600 text-white' : 'bg-white/5 text-[#cbb8ae]'
          }`}
        >
          <Heart className={`w-3.5 h-3.5 ${heartedPhotos.length > 0 ? 'fill-current' : ''}`} />
          Đã tim ({heartedPhotos.length})
        </button>
      </div>

      {/* Photo Grid */}
      <div className="flex-1 overflow-y-auto p-3">
        {displayedPhotos.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-xs mx-auto space-y-2.5">
            <Heart className="w-10 h-10 text-[#d96b43]/50" />
            <div className="font-bold text-sm">
              {filterTab === 'selected'
                ? 'Bạn chưa tim tấm ảnh nào'
                : 'Đang chờ thợ ảnh đẩy ảnh lên...'}
            </div>
            <p className="text-xs text-[#a58f84]">
              {filterTab === 'selected'
                ? 'Hãy quay lại tab Tất cả và bấm biểu tượng ❤️ ở những tấm bạn thích.'
                : 'Ảnh vừa chụp và chỉnh màu Nhà Thờ Đức Bà sẽ tự động hiện ngay tại đây.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pb-24">
            {displayedPhotos.map((photo) => (
              <div
                key={photo.id}
                className={`relative rounded-2xl overflow-hidden bg-[#1e1512] border-2 transition ${
                  photo.hearted ? 'border-rose-500 shadow-[0_0_16px_rgba(244,63,94,0.25)]' : 'border-white/5'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setLightboxPhotoId(photo.id)}
                  className="block w-full aspect-[4/5] overflow-hidden"
                >
                  <img
                    src={photo.editedUrl || photo.rawUrl}
                    alt={photo.filename}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                </button>

                {/* Heart Button */}
                <button
                  type="button"
                  onClick={() => onToggleHeart(photo.id, !photo.hearted)}
                  className={`absolute bottom-2 right-2 w-10 h-10 rounded-full flex items-center justify-center backdrop-blur-md transition active:scale-90 shadow-lg ${
                    photo.hearted
                      ? 'bg-rose-600 text-white'
                      : 'bg-black/55 text-white/90 hover:bg-black/75'
                  }`}
                  aria-label="Tim ảnh này"
                >
                  <Heart className={`w-5 h-5 ${photo.hearted ? 'fill-white' : ''}`} />
                </button>

                {/* Single download shortcut */}
                <a
                  href={`/api/sessions/${encodeURIComponent(session.id)}/photos/${encodeURIComponent(photo.id)}/download`}
                  download
                  className="absolute bottom-2 left-2 w-9 h-9 rounded-full bg-black/55 backdrop-blur-md text-white/90 flex items-center justify-center hover:bg-black/75"
                  title="Tải ảnh này"
                >
                  <Download className="w-4 h-4" />
                </a>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Sticky Finish CTA */}
      {publishedPhotos.length > 0 && (
        <div className="p-3 bg-[#18110e] border-t border-white/10">
          <button
            type="button"
            onClick={handleFinishSelection}
            disabled={markingDone || heartedPhotos.length === 0}
            className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-rose-600 to-[#d96b43] disabled:opacity-40 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg active:scale-98"
          >
            <CheckCircle2 className="w-5 h-5" />
            {heartedPhotos.length > 0
              ? `Lựa xong (${heartedPhotos.length} ảnh) · Quét QR lấy ảnh`
              : 'Hãy chạm ❤️ để chọn ít nhất 1 ảnh'}
          </button>
        </div>
      )}

      {/* Fullscreen Lightbox */}
      {lightboxPhoto && (
        <div className="fixed inset-0 z-50 bg-black flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 bg-black/60">
            <span className="text-xs text-white/80 font-medium">
              {lightboxIdx + 1} / {displayedPhotos.length}
            </span>
            <button
              type="button"
              onClick={() => setLightboxPhotoId(null)}
              className="p-2 rounded-full bg-white/10 text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="relative flex-1 flex items-center justify-center overflow-hidden p-2">
            <img
              src={lightboxPhoto.editedUrl || lightboxPhoto.rawUrl}
              alt={lightboxPhoto.filename}
              className="max-w-full max-h-full object-contain"
            />

            {lightboxIdx > 0 && (
              <button
                type="button"
                onClick={() => setLightboxPhotoId(displayedPhotos[lightboxIdx - 1].id)}
                className="absolute left-2 p-2.5 rounded-full bg-black/55 text-white"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
            )}
            {lightboxIdx < displayedPhotos.length - 1 && (
              <button
                type="button"
                onClick={() => setLightboxPhotoId(displayedPhotos[lightboxIdx + 1].id)}
                className="absolute right-2 p-2.5 rounded-full bg-black/55 text-white"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            )}
          </div>

          <div className="p-4 bg-black/80 border-t border-white/10 flex items-center gap-3">
            <button
              type="button"
              onClick={() => onToggleHeart(lightboxPhoto.id, !lightboxPhoto.hearted)}
              className={`flex-1 py-3 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 ${
                lightboxPhoto.hearted ? 'bg-rose-600 text-white' : 'bg-white/15 text-white'
              }`}
            >
              <Heart className={`w-5 h-5 ${lightboxPhoto.hearted ? 'fill-white' : ''}`} />
              {lightboxPhoto.hearted ? 'Đã tim tấm này' : 'Tim tấm này'}
            </button>
            <a
              href={`/api/sessions/${encodeURIComponent(session.id)}/photos/${encodeURIComponent(lightboxPhoto.id)}/download`}
              download
              className="px-5 py-3 rounded-2xl bg-[#ffb563] text-[#1a110e] font-bold text-sm flex items-center gap-2"
            >
              <Download className="w-5 h-5" />
              Tải
            </a>
          </div>
        </div>
      )}

      {/* Delivery & QR Modal */}
      {showDeliveryModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center">
          <div className="w-full max-w-md bg-[#1a120f] border border-white/10 rounded-t-3xl sm:rounded-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-white/10">
              <div className="font-bold text-sm flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                Nhận {heartedPhotos.length > 0 ? heartedPhotos.length : publishedPhotos.length} ảnh chất lượng cao
              </div>
              <button
                type="button"
                onClick={() => setShowDeliveryModal(false)}
                className="p-1.5 rounded-full bg-white/5 text-[#d7c3b8]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-4">
              {/* QR to scan from client's own phone */}
              {zipQrUrl && heartedPhotos.length > 0 && (
                <div className="bg-white rounded-2xl p-4 text-[#1a110e] flex flex-col items-center">
                  <img src={zipQrUrl} alt="QR Download ZIP" className="w-48 h-48 object-contain" />
                  <div className="text-center mt-2">
                    <div className="font-bold text-sm">Quét QR để tải ngay {heartedPhotos.length} ảnh đã tim</div>
                    <div className="text-[11px] text-neutral-600">
                      (Dùng Camera điện thoại quét trực tiếp qua Wi-Fi tại chỗ)
                    </div>
                  </div>
                </div>
              )}

              {/* Direct ZIP button */}
              <a
                href={zipDownloadUrl}
                download
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#d96b43] to-[#ffb563] text-[#1a110e] font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg"
              >
                <Download className="w-5 h-5" />
                Tải trọn bộ (.ZIP) ngay về máy
              </a>

              {/* Individual saves (great for iOS Camera Roll) */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#cbb8ae]">
                  Hoặc tải từng tấm (lưu thẳng vào Thư viện ảnh):
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(heartedPhotos.length > 0 ? heartedPhotos : publishedPhotos).map((p, idx) => (
                    <a
                      key={p.id}
                      href={`/api/sessions/${encodeURIComponent(session.id)}/photos/${encodeURIComponent(p.id)}/download`}
                      download
                      className="relative aspect-square rounded-xl overflow-hidden border border-white/10 group"
                    >
                      <img
                        src={p.editedUrl || p.rawUrl}
                        alt={p.filename}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-x-0 bottom-0 bg-black/70 py-1 text-center text-[10px] font-bold text-white flex items-center justify-center gap-1">
                        <Download className="w-3 h-3 text-[#ffb563]" /> #{idx + 1}
                      </div>
                    </a>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

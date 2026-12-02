import React, { useEffect, useState } from 'react';
import { X, QrCode, Wifi, Download, Heart, ExternalLink, Copy } from 'lucide-react';
import { HealthInfo, SessionInfo } from '../types';

interface QrData {
  clientUrl: string;
  selectedUrl: string;
  zipUrl: string;
  clientQrDataUrl: string;
  selectedQrDataUrl: string;
  zipQrDataUrl: string;
  wifiQrDataUrl: string | null;
  wifiConfig: { ssid: string; password: string; security: string };
}

interface QrShareModalProps {
  open: boolean;
  onClose: () => void;
  session: SessionInfo;
  health: HealthInfo | null;
  onSwitchToClientMode: () => void;
  onWifiUpdated: () => void;
}

export const QrShareModal: React.FC<QrShareModalProps> = ({
  open,
  onClose,
  session,
  health,
  onSwitchToClientMode,
  onWifiUpdated,
}) => {
  const [qrTab, setQrTab] = useState<'gallery' | 'zip' | 'wifi'>('gallery');
  const [qrData, setQrData] = useState<QrData | null>(null);
  const [selectedHost, setSelectedHost] = useState<string>('');
  const [ssid, setSsid] = useState(health?.wifiConfig?.ssid || '');
  const [password, setPassword] = useState(health?.wifiConfig?.password || '');
  const [savingWifi, setSavingWifi] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const publishedCount = session.photos.filter((p) => p.published).length;
  const heartedCount = session.photos.filter((p) => p.published && p.hearted).length;

  useEffect(() => {
    if (!open) return;
    const defaultHost = selectedHost || (health ? `${health.preferredIp}:${health.port}` : window.location.host);
    fetch(`/api/sessions/${encodeURIComponent(session.id)}/qr?host=${encodeURIComponent(defaultHost)}`)
      .then((r) => r.json())
      .then((data) => {
        setQrData(data);
        if (data.wifiConfig) {
          setSsid(data.wifiConfig.ssid || '');
          setPassword(data.wifiConfig.password || '');
        }
      })
      .catch(() => {});
  }, [open, session.id, selectedHost, health, heartedCount]);

  if (!open) return null;

  const handleSaveWifi = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingWifi(true);
    try {
      await fetch('/api/wifi-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ssid, password, security: 'WPA' }),
      });
      onWifiUpdated();
      const hostParam = selectedHost || (health ? `${health.preferredIp}:${health.port}` : window.location.host);
      const res = await fetch(`/api/sessions/${encodeURIComponent(session.id)}/qr?host=${encodeURIComponent(hostParam)}`);
      setQrData(await res.json());
    } finally {
      setSavingWifi(false);
    }
  };

  const activeQrImg =
    qrTab === 'gallery'
      ? qrData?.clientQrDataUrl
      : qrTab === 'zip'
        ? qrData?.zipQrDataUrl
        : qrData?.wifiQrDataUrl;

  const activeUrl = qrTab === 'zip' ? qrData?.zipUrl : qrData?.clientUrl;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center">
      <div className="w-full max-w-md bg-[#1a120f] border border-white/10 rounded-t-3xl sm:rounded-3xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-white/10">
          <div className="flex items-center gap-2">
            <QrCode className="w-5 h-5 text-[#ffb563]" />
            <div>
              <h2 className="font-bold text-sm">Mã QR Cho Khách Quét</h2>
              <p className="text-[11px] text-[#b49d92]">
                {publishedCount} ảnh đã đẩy · {heartedCount} ảnh khách đã tim ❤️
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full bg-white/5 hover:bg-white/10 text-[#d7c3b8]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-3 gap-1.5 px-4 pt-3">
          <button
            type="button"
            onClick={() => setQrTab('gallery')}
            className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 ${
              qrTab === 'gallery' ? 'bg-[#d96b43] text-white' : 'bg-white/5 text-[#cbb8ae]'
            }`}
          >
            <Heart className="w-3.5 h-3.5" />
            Lựa ảnh
          </button>
          <button
            type="button"
            onClick={() => setQrTab('zip')}
            className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 ${
              qrTab === 'zip' ? 'bg-[#d96b43] text-white' : 'bg-white/5 text-[#cbb8ae]'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            Tải ({heartedCount})
          </button>
          <button
            type="button"
            onClick={() => setQrTab('wifi')}
            className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 ${
              qrTab === 'wifi' ? 'bg-[#d96b43] text-white' : 'bg-white/5 text-[#cbb8ae]'
            }`}
          >
            <Wifi className="w-3.5 h-3.5" />
            Wi-Fi
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-3.5">
          {/* Host IP selector if multiple interfaces */}
          {health && health.ips.length > 0 && (
            <div className="flex items-center justify-between gap-2 text-[11px] bg-white/[0.04] px-3 py-2 rounded-xl border border-white/5">
              <span className="text-[#b49d92] shrink-0">IP phát QR:</span>
              <select
                value={selectedHost || `${health.preferredIp}:${health.port}`}
                onChange={(e) => setSelectedHost(e.target.value)}
                className="bg-transparent text-[#ffb563] font-mono font-bold focus:outline-none text-right"
              >
                {health.ips.map((ip) => (
                  <option key={ip.address} value={`${ip.address}:${health.port}`} className="bg-[#1a120f]">
                    {ip.address}:{health.port} ({ip.name})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* QR Display */}
          {qrTab !== 'wifi' && (
            <div className="flex flex-col items-center bg-white rounded-2xl p-4 text-[#1a110e]">
              {activeQrImg ? (
                <img src={activeQrImg} alt="QR Code" className="w-56 h-56 object-contain" />
              ) : (
                <div className="w-56 h-56 flex items-center justify-center text-sm">Đang tạo QR...</div>
              )}
              <div className="text-center mt-2 space-y-0.5">
                <div className="font-bold text-sm">
                  {qrTab === 'gallery'
                    ? 'Quét để xem & tim ❤️ ảnh vừa chụp'
                    : `Quét để tải ${heartedCount} ảnh đã tim (.ZIP)`}
                </div>
                {qrTab === 'zip' && heartedCount === 0 && (
                  <div className="text-xs text-amber-700 font-medium">
                    Khách chưa tim ảnh nào — hãy chọn tim trước khi tải ZIP
                  </div>
                )}
              </div>
            </div>
          )}

          {qrTab === 'wifi' && (
            <div className="space-y-3">
              {qrData?.wifiQrDataUrl && (
                <div className="flex flex-col items-center bg-white rounded-2xl p-3 text-[#1a110e]">
                  <img src={qrData.wifiQrDataUrl} alt="Wi-Fi QR" className="w-44 h-44 object-contain" />
                  <div className="font-bold text-xs mt-1">
                    Quét bằng Camera để vào Wi-Fi: {qrData.wifiConfig.ssid}
                  </div>
                </div>
              )}
              <form onSubmit={handleSaveWifi} className="space-y-2 bg-white/[0.04] p-3 rounded-2xl border border-white/10">
                <div className="text-xs font-semibold text-[#ffb563]">
                  Cài đặt Điểm phát Wi-Fi (Hotspot) Samsung A73
                </div>
                <input
                  type="text"
                  value={ssid}
                  onChange={(e) => setSsid(e.target.value)}
                  placeholder="Tên Wi-Fi Hotspot (vd: SamsungA73_Photo)"
                  className="w-full bg-black/40 border border-white/15 rounded-xl px-3 py-2 text-xs text-white"
                />
                <input
                  type="text"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mật khẩu Wi-Fi"
                  className="w-full bg-black/40 border border-white/15 rounded-xl px-3 py-2 text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={savingWifi}
                  className="w-full py-2 rounded-xl bg-[#d96b43] text-white text-xs font-bold"
                >
                  {savingWifi ? 'Đang tạo QR Wi-Fi...' : 'Lưu & Tạo QR Wi-Fi'}
                </button>
              </form>
            </div>
          )}

          {activeUrl && qrTab !== 'wifi' && (
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard?.writeText(activeUrl).catch(() => {});
                setCopiedUrl(true);
                setTimeout(() => setCopiedUrl(false), 1800);
              }}
              className="w-full py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 text-[11px] font-mono text-[#cbb8ae] flex items-center justify-between gap-2"
            >
              <span className="truncate">{activeUrl}</span>
              <span className="inline-flex items-center gap-1 text-[#ffb563] shrink-0 font-sans font-semibold">
                <Copy className="w-3.5 h-3.5" />
                {copiedUrl ? 'Đã chép' : 'Chép link'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onClose();
              onSwitchToClientMode();
            }}
            className="w-full py-3 rounded-2xl bg-[#ffb563] text-[#1a110e] font-bold text-xs flex items-center justify-center gap-2 active:scale-98"
          >
            <ExternalLink className="w-4 h-4" />
            Mở màn hình Khách lựa ảnh ngay trên máy này
          </button>
        </div>
      </div>
    </div>
  );
};

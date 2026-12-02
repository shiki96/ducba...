import React, { useState } from 'react';
import {
  X,
  Wifi,
  Usb,
  FolderSync,
  CheckCircle2,
  Copy,
  Zap,
  Camera,
} from 'lucide-react';
import { HealthInfo } from '../types';

interface ConnectionModalProps {
  open: boolean;
  onClose: () => void;
  health: HealthInfo | null;
  autoPublish: boolean;
  onToggleAutoPublish: (val: boolean) => void;
  onUploadFiles: (files: FileList | File[], source: 'usb' | 'upload') => Promise<void>;
  watchingFolder: boolean;
  onStartFolderWatch: () => Promise<void>;
  onStopFolderWatch: () => void;
}

type ConnTab = 'wifi' | 'usb';
type CameraBrand = 'sony' | 'canon' | 'fuji' | 'nikon';

const BRAND_GUIDES: Record<CameraBrand, { title: string; steps: string[] }> = {
  sony: {
    title: 'Sony Alpha (A7III / A7IV / A7C / ZV-E10...)',
    steps: [
      'Bật Phát Wi-Fi (Hotspot) trên Samsung A73, cho máy ảnh Sony kết nối vào Wi-Fi này.',
      'Trên máy ảnh: Menu → Network → FTP Transfer Func. → FTP Function: On → Auto Transfer: On.',
      'Server Setting: Host = IP bên trên, Port = 2121, Passive Mode = On, User = camera, Pass = 1234.',
      'Chụp thử 1 tấm → ảnh tự bay thẳng vào app trong ~1 giây!',
    ],
  },
  canon: {
    title: 'Canon EOS R / 6DII / 5DIV / RP / R8...',
    steps: [
      'Cho máy ảnh Canon kết nối vào Wi-Fi Hotspot của Samsung A73.',
      'Menu Wi-Fi/Network → FTP Transfer → Cài đặt mới → Passive Mode: Enable.',
      'Nhập IP & Port 2121 bên trên (User: camera, Pass: 1234), bật Automatic transfer.',
      'Hoặc dùng app Canon Camera Connect lưu ảnh về thư mục rồi bật Theo dõi thư mục bên tab USB.',
    ],
  },
  fuji: {
    title: 'Fujifilm X-T / X-S / X100...',
    steps: [
      'Bật Wi-Fi Hotspot trên Samsung A73 và kết nối máy ảnh Fujifilm vào.',
      'Hoặc dùng USB-C OTG cắm trực tiếp vào cổng Type-C trên Samsung A73 (khuyên dùng cho Fuji đời cũ!).',
      'Với dòng hỗ trợ FTP (X-T4/X-T5/X-H2): nhập IP + Port 2121 + Auto Transfer.',
    ],
  },
  nikon: {
    title: 'Nikon Z5 / Z6 / Z7 / Z8 / Zf...',
    steps: [
      'Menu Network → Connect to FTP server → Kết nối vào Wi-Fi Hotspot của Samsung A73.',
      'Nhập Host IP & Port 2121, PASV Mode: On, User: camera, Pass: 1234.',
      'Bật Auto upload → Chụp là ảnh bay sang Samsung A73 ngay lập tức.',
    ],
  },
};

export const ConnectionModal: React.FC<ConnectionModalProps> = ({
  open,
  onClose,
  health,
  autoPublish,
  onToggleAutoPublish,
  onUploadFiles,
  watchingFolder,
  onStartFolderWatch,
  onStopFolderWatch,
}) => {
  const [tab, setTab] = useState<ConnTab>('wifi');
  const [brand, setBrand] = useState<CameraBrand>('sony');
  const [copied, setCopied] = useState(false);
  const [usbMtpActive, setUsbMtpActive] = useState(false);
  const [usbMtpStatus, setUsbMtpStatus] = useState<string | null>(null);

  if (!open) return null;

  const preferredIp = health?.preferredIp || window.location.hostname || '192.168.43.1';
  const ftpPort = health?.ftpPort || 2121;
  const supportsDirPicker = typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
  const nativeCameraMtp = (window as unknown as {
    Capacitor?: {
      Plugins?: {
        CameraMtp?: {
          startUsbCameraWatch: () => Promise<{ connected?: boolean; pendingPermission?: boolean; device?: string }>;
          stopUsbCameraWatch: () => Promise<void>;
        };
      };
    };
  }).Capacitor?.Plugins?.CameraMtp;

  const handleNativeUsbMtp = async () => {
    if (!nativeCameraMtp) return;
    try {
      if (usbMtpActive) {
        await nativeCameraMtp.stopUsbCameraWatch();
        setUsbMtpActive(false);
        setUsbMtpStatus('Đã ngắt theo dõi USB-C OTG.');
      } else {
        const res = await nativeCameraMtp.startUsbCameraWatch();
        setUsbMtpActive(true);
        setUsbMtpStatus(
          res.connected
            ? `Đã kết nối USB-C: ${res.device || 'Camera'} — Chụp là tự đẩy ảnh!`
            : 'Hãy bấm Cho phép quyền USB trên điện thoại Samsung A73.',
        );
      }
    } catch (err) {
      setUsbMtpStatus(err instanceof Error ? err.message : 'Chưa phát hiện máy ảnh USB-C.');
    }
  };

  const copyFtpInfo = async () => {
    const text = `ftp://${preferredIp}:${ftpPort} | User: camera | Pass: 1234`;
    await navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center">
      <div className="w-full max-w-lg bg-[#1a120f] border border-white/10 rounded-t-3xl sm:rounded-3xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Camera className="w-5 h-5 text-[#ffb563]" />
            <h2 className="font-bold text-base">Kết nối Máy Ảnh (Samsung A73)</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full bg-white/5 hover:bg-white/10 text-[#d7c3b8]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Auto-publish switch */}
        <div className="mx-4 mt-3 p-3 rounded-2xl bg-[#271b16] border border-[#d96b43]/30 flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Zap className="w-5 h-5 text-[#ffb563] shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-bold text-[#faf3ee]">
                Tự động áp màu & đẩy khách ngay khi chụp
              </div>
              <div className="text-[11px] text-[#baa499]">
                Vừa bấm máy là tự làm mịn da + áp bộ lọc hiện tại rồi đẩy thẳng lên màn hình khách
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onToggleAutoPublish(!autoPublish)}
            className={`w-12 h-7 rounded-full transition p-1 shrink-0 ${
              autoPublish ? 'bg-[#d96b43]' : 'bg-white/15'
            }`}
          >
            <div
              className={`w-5 h-5 rounded-full bg-white transition-transform ${
                autoPublish ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 px-4 pt-3">
          <button
            type="button"
            onClick={() => setTab('wifi')}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold transition ${
              tab === 'wifi'
                ? 'bg-[#d96b43] text-white'
                : 'bg-white/5 text-[#cbb8ae]'
            }`}
          >
            <Wifi className="w-4 h-4" />
            Không dây (Wi-Fi FTP)
          </button>
          <button
            type="button"
            onClick={() => setTab('usb')}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold transition ${
              tab === 'usb'
                ? 'bg-[#d96b43] text-white'
                : 'bg-white/5 text-[#cbb8ae]'
            }`}
          >
            <Usb className="w-4 h-4" />
            Có dây (USB-C OTG / Thư mục)
          </button>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-3.5 text-xs">
          {tab === 'wifi' ? (
            <>
              <div className="p-3.5 rounded-2xl bg-black/35 border border-white/10 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[#c5b0a5] font-medium">FTP Server đang chạy sẵn</span>
                  <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Đang lắng nghe
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="bg-white/5 p-2 rounded-xl">
                    <div className="text-[#9e897e]">Host / IP</div>
                    <div className="font-mono font-bold text-[#ffb563] text-sm">{preferredIp}</div>
                  </div>
                  <div className="bg-white/5 p-2 rounded-xl">
                    <div className="text-[#9e897e]">Port (PASV)</div>
                    <div className="font-mono font-bold text-[#ffb563] text-sm">{ftpPort}</div>
                  </div>
                  <div className="bg-white/5 p-2 rounded-xl">
                    <div className="text-[#9e897e]">Tài khoản (User)</div>
                    <div className="font-mono font-semibold text-white">camera</div>
                  </div>
                  <div className="bg-white/5 p-2 rounded-xl">
                    <div className="text-[#9e897e]">Mật khẩu (Pass)</div>
                    <div className="font-mono font-semibold text-white">1234</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={copyFtpInfo}
                  className="w-full py-2 rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center gap-1.5 font-semibold"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copied ? 'Đã copy thông số FTP!' : 'Copy thông số FTP'}
                </button>
              </div>

              {/* Camera brand guide */}
              <div className="space-y-2">
                <div className="text-[#d7c3b8] font-semibold">Hướng dẫn cài đặt nhanh theo hãng máy:</div>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['sony', 'canon', 'fuji', 'nikon'] as CameraBrand[]).map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setBrand(b)}
                      className={`py-1.5 rounded-lg uppercase font-bold text-[11px] ${
                        brand === b ? 'bg-[#ffb563] text-[#1a110e]' : 'bg-white/5 text-[#cbb8ae]'
                      }`}
                    >
                      {b}
                    </button>
                  ))}
                </div>
                <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 space-y-1.5">
                  <div className="font-bold text-[#ffb563]">{BRAND_GUIDES[brand].title}</div>
                  <ol className="list-decimal list-inside space-y-1 text-[#d7c3b8] leading-relaxed">
                    {BRAND_GUIDES[brand].steps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="p-3.5 rounded-2xl bg-black/35 border border-white/10 space-y-2.5">
                <div className="font-bold text-[#ffb563] text-sm">
                  Cách 1: Cắm cáp USB-C / Đầu đọc thẻ nhớ vào Samsung A73
                </div>
                <p className="text-[#cbb8ae] leading-relaxed">
                  Khi cắm cáp USB-C OTG vào máy ảnh hoặc đầu đọc thẻ nhớ, Samsung A73 sẽ hiện ổ đĩa DCIM trong trình quản lý tệp.
                </p>

                <div className="flex flex-col gap-2">
                  {nativeCameraMtp && (
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={handleNativeUsbMtp}
                        className={`w-full py-2.5 px-3 rounded-xl font-bold flex items-center justify-center gap-2 ${
                          usbMtpActive
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#ffb563] text-[#1a110e]'
                        }`}
                      >
                        <Usb className="w-4 h-4" />
                        {usbMtpActive
                          ? 'Đang nhận ảnh trực tiếp từ USB-C OTG (Bấm để dừng)'
                          : 'Kết nối trực tiếp cáp USB-C OTG (PTP/MTP)'}
                      </button>
                      {usbMtpStatus && (
                        <div className="text-[11px] text-[#ffb563] px-1">{usbMtpStatus}</div>
                      )}
                    </div>
                  )}

                  <label className="w-full py-2.5 px-3 rounded-xl bg-[#d96b43] text-white font-bold text-center cursor-pointer active:scale-98">
                    Chọn ảnh từ USB OTG / Thư viện máy
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={async (e) => {
                        if (e.target.files && e.target.files.length > 0) {
                          await onUploadFiles(e.target.files, 'usb');
                          onClose();
                        }
                      }}
                    />
                  </label>

                  {supportsDirPicker && (
                    <button
                      type="button"
                      onClick={watchingFolder ? onStopFolderWatch : onStartFolderWatch}
                      className={`w-full py-2.5 px-3 rounded-xl font-bold flex items-center justify-center gap-2 ${
                        watchingFolder
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white/10 hover:bg-white/15 text-[#faf3ee]'
                      }`}
                    >
                      <FolderSync className="w-4 h-4" />
                      {watchingFolder
                        ? 'Đang tự động theo dõi thư mục (Bấm để dừng)'
                        : 'Tự động theo dõi thư mục DCIM / Camera'}
                    </button>
                  )}
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-1.5">
                <div className="font-bold text-[#ffb563]">
                  Cách 2: Hot Folder / Native USB-PTP Bridge
                </div>
                <p className="text-[#cbb8ae] leading-relaxed">
                  Bất kỳ ảnh JPEG nào được copy vào thư mục:
                </p>
                <div className="font-mono text-[11px] bg-black/50 p-2 rounded-lg text-[#ffb563] break-all">
                  {health?.incomingDir || 'data/incoming'}
                </div>
                <p className="text-[#9e897e] leading-relaxed">
                  (bởi app camera, script WIA Windows, gPhoto2 hoặc plugin Android USB-MTP đính kèm) đều tự động nhảy vào hàng chờ chỉnh ảnh ngay lập tức.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

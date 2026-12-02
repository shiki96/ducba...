export interface EditParams {
  skinSmooth: number;        // 0..100
  skinGlow: number;          // 0..100
  exposure: number;          // -100..100
  contrast: number;          // -100..100
  highlights: number;        // -100..100
  shadows: number;           // -100..100
  temperature: number;       // -100..100
  tint: number;              // -100..100
  vibrance: number;          // -100..100
  saturation: number;        // -100..100
  brickBoost: number;        // 0..100 (Red brick & warm terracotta pop)
  fade: number;              // 0..100
  grain: number;             // 0..100
  vignette: number;          // 0..100
  splitHighlightHue: number; // 0..360
  splitHighlightSat: number; // 0..100
  splitShadowHue: number;    // 0..360
  splitShadowSat: number;    // 0..100
}

export interface Preset {
  id: string;
  name: string;
  subtitle: string;
  badge: string;
  swatch: [string, string];
  isCustom?: boolean;
  params: EditParams;
}

export interface PhotoItem {
  id: string;
  filename: string;
  rawUrl: string;
  editedUrl: string | null;
  editedFilename: string | null;
  published: boolean;
  hearted: boolean;
  heartedAt: number | null;
  presetId: string | null;
  editParams: EditParams | null;
  source: 'ftp' | 'usb' | 'folder' | 'upload';
  createdAt: number;
}

export interface SessionInfo {
  id: string;
  name: string;
  createdAt: number;
  clientDone: boolean;
  photos: PhotoItem[];
}

export interface HealthInfo {
  ok: boolean;
  port: number;
  ftpPort: number;
  ips: { name: string; address: string; priority: number }[];
  preferredIp: string;
  incomingDir: string;
  activeSessionId: string;
  wifiConfig: {
    ssid: string;
    password: string;
    security: string;
  };
}

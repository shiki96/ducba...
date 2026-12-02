import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ducbasnap.app',
  appName: 'Đức Bà Snap',
  webDir: 'client/dist',
  server: {
    url: 'http://127.0.0.1:3456',
    cleartext: true,
    androidScheme: 'http',
    allowNavigation: ['127.0.0.1', 'localhost'],
  },
  android: {
    allowMixedContent: true,
  },
};

export default config;

import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.monolith.audio',
  appName: 'Monolith Audio',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#09090b',
    allowMixedContent: true,
  },
};

export default config;

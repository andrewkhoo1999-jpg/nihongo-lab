import type { CapacitorConfig } from '@capacitor/cli';

const serverUrl = (process.env.CAPACITOR_SERVER_URL || '').trim();
const isHttpCleartext = serverUrl.startsWith('http://');

const config: CapacitorConfig = {
  appId: 'com.nihongolab.immersion',
  appName: '日本語 Lab',
  webDir: 'ios-shell',
  ...(serverUrl
    ? {
        server: {
          url: serverUrl,
          cleartext: isHttpCleartext,
          errorPath: 'index.html',
        },
      }
    : {}),
  ios: {
    contentInset: 'never',
    allowsLinkPreview: false,
    scrollEnabled: true,
    backgroundColor: '#F7F5F0',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 800,
      launchAutoHide: true,
      backgroundColor: '#F7F5F0',
      showSpinner: false,
    },
    StatusBar: {
      style: 'DARK',
      overlaysWebView: true,
    },
  },
};

export default config;

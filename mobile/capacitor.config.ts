import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.vikatech.smarthome',
  appName: 'VikaTech',
  webDir: 'www',
  server: {
    // Keep the Android app on the same deployed web build and backend as the website.
    // The URL can be changed here when the production site moves; no website source
    // changes are required for an Android build.
    url: 'https://home-automation-mauve-one.vercel.app/',
    cleartext: false,
    androidScheme: 'https',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 900,
      launchAutoHide: true,
      backgroundColor: '#09090b',
      showSpinner: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#09090b',
    },
  },
};

export default config;

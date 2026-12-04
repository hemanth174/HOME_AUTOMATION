export const NATIVE_OAUTH_REDIRECT_URL = 'com.vikatech.smarthome://login-callback';
export const NATIVE_OAUTH_CALLBACK_EVENT = 'vikatech-native-oauth-callback';
export const NATIVE_OAUTH_CALLBACK_STORAGE_KEY = 'vt_native_oauth_callback';

export const isNativeShell = () => (
  typeof window !== 'undefined' &&
  Boolean(
    window.Capacitor?.isNativePlatform?.() ||
    window.Capacitor?.Plugins?.App?.addListener,
  )
);

export const isNativeOAuthCallbackUrl = (url) => (
  typeof url === 'string' && url.startsWith(NATIVE_OAUTH_REDIRECT_URL)
);


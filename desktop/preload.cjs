const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vikatechDesktop', Object.freeze({
  appName: 'VikaTech',
  desktop: true,
  copyToClipboard: (text) => ipcRenderer.invoke('vikatech-copy-to-clipboard', String(text ?? '')),
  showMeetingNotification: (payload) => ipcRenderer.invoke('vikatech-meeting-notification', payload),
  windowControls: Object.freeze({
    minimize: () => ipcRenderer.send('vikatech-window-minimize'),
    toggleMaximize: () => ipcRenderer.invoke('vikatech-window-toggle-maximize'),
    close: () => ipcRenderer.send('vikatech-window-close'),
    isMaximized: () => ipcRenderer.invoke('vikatech-window-is-maximized'),
    onStateChange: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const listener = (_event, state) => callback(state);
      ipcRenderer.on('vikatech-window-state', listener);
      return () => ipcRenderer.removeListener('vikatech-window-state', listener);
    },
  }),
  onOAuthStatus: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('vikatech-oauth-status', listener);
    return () => ipcRenderer.removeListener('vikatech-oauth-status', listener);
  },
}));

const {
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  session,
  shell,
  Tray,
} = require('electron');
const https = require('node:https');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

const APP_NAME = 'VikaTech';
const WINDOW_TITLE = 'VikaTech | Smart Home Automation';
const TITLEBAR_HEIGHT = 34;
const DEFAULT_URL = 'https://home-automation-mauve-one.vercel.app/';
const DEFAULT_UPDATE_URL = 'https://api.github.com/repos/hemanth174/HOME_AUTOMATION/releases/latest';
const START_URL = process.env.VIKATECH_URL || DEFAULT_URL;
const UPDATE_URL = process.env.VIKATECH_UPDATE_URL || DEFAULT_UPDATE_URL;
const IS_KIOSK = process.argv.includes('--kiosk') || /^(1|true|yes)$/i.test(process.env.VIKATECH_KIOSK || '');

const appLock = app.requestSingleInstanceLock();
if (!appLock) {
  app.quit();
}

let mainWindow = null;
let authWindow = null;
let tray = null;
let updateDownloadInFlight = false;
let updateTimer = null;
let updateCheckInFlight = false;
let lastNotifiedUpdate = null;
let iconDataUrlCache = null;
let isQuitting = false;

function senderMainWindow(event) {
  const candidate = BrowserWindow.fromWebContents(event.sender);
  return candidate && candidate === mainWindow ? candidate : null;
}

function sendWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('vikatech-window-state', {
    maximized: mainWindow.isMaximized(),
  });
}

function sendOAuthStatus(status, message = '') {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('vikatech-oauth-status', { status, message });
}

ipcMain.on('vikatech-window-minimize', (event) => {
  senderMainWindow(event)?.minimize();
});

ipcMain.handle('vikatech-window-toggle-maximize', (event) => {
  const window = senderMainWindow(event);
  if (!window) return false;
  if (window.isMaximized()) window.unmaximize();
  else window.maximize();
  return window.isMaximized();
});

ipcMain.handle('vikatech-window-is-maximized', (event) => {
  return Boolean(senderMainWindow(event)?.isMaximized());
});

ipcMain.on('vikatech-window-close', (event) => {
  senderMainWindow(event)?.close();
});

function safeUrl(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function hostMatches(hostname, rule) {
  const host = hostname.toLowerCase();
  const normalizedRule = rule.trim().toLowerCase();
  if (!normalizedRule) return false;
  if (normalizedRule.startsWith('*.')) {
    const suffix = normalizedRule.slice(1);
    return host.endsWith(suffix) && host !== suffix.slice(1);
  }
  return host === normalizedRule;
}

const startUrl = safeUrl(START_URL) || safeUrl(DEFAULT_URL);
const configuredHosts = (process.env.VIKATECH_ALLOWED_HOSTS || '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

const oauthHostRules = [
  'login.microsoftonline.com',
  '*.microsoftonline.com',
  'login.live.com',
  'account.live.com',
  'accounts.google.com',
  '*.google.com',
  '*.googleusercontent.com',
  'oauth2.googleapis.com',
  'github.com',
  '*.github.com',
  '*.supabase.co',
];

const allowedHosts = [
  startUrl.hostname,
  'localhost',
  '127.0.0.1',
  ...oauthHostRules,
  ...configuredHosts,
];

function isAllowedUrl(value) {
  const target = safeUrl(value);
  if (!target) return false;
  if (target.protocol === 'about:') return target.href === 'about:blank';
  if (!['http:', 'https:'].includes(target.protocol)) return false;
  return allowedHosts.some((rule) => hostMatches(target.hostname, rule));
}

function isPrimaryAppUrl(value) {
  const target = safeUrl(value);
  return Boolean(target && startUrl && target.origin === startUrl.origin);
}

ipcMain.handle('vikatech-meeting-notification', (event, payload = {}) => {
  const window = senderMainWindow(event);
  const senderUrl = event.senderFrame?.url || event.sender.getURL();
  const target = safeUrl(payload.url);
  if (
    !window ||
    !isPrimaryAppUrl(senderUrl) ||
    !target ||
    !isPrimaryAppUrl(target.href) ||
    !/^\/meeting\/[A-Za-z0-9_-]{8,80}$/.test(target.pathname) ||
    !Notification.isSupported()
  ) return false;

  const notification = new Notification({
    title: String(payload.title || 'VikaTech meeting').slice(0, 100),
    body: String(payload.body || 'A VikaTech meeting needs your attention.').slice(0, 240),
    icon: iconPath(),
  });
  notification.on('click', () => {
    if (!window.isDestroyed()) {
      focusMainWindow();
      window.loadURL(target.href).catch(() => {});
    }
  });
  notification.show();
  return true;
});

ipcMain.handle('vikatech-copy-to-clipboard', (event, value) => {
  const window = senderMainWindow(event);
  const senderUrl = event.senderFrame?.url || event.sender.getURL();
  if (!window || !isPrimaryAppUrl(senderUrl)) return false;
  try {
    clipboard.writeText(String(value ?? '').slice(0, 100_000));
    return true;
  } catch {
    return false;
  }
});

function isOAuthNavigation(value) {
  const target = safeUrl(value);
  if (!target || isPrimaryAppUrl(value)) return false;
  if (!oauthHostRules.some((rule) => hostMatches(target.hostname, rule))) return false;
  const pathAndQuery = `${target.pathname}${target.search}`.toLowerCase();
  return pathAndQuery.includes('oauth')
    || pathAndQuery.includes('authorize')
    || target.searchParams.has('client_id')
    || target.searchParams.has('redirect_uri');
}

function showLoadError(errorDescription) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  dialog.showMessageBox(mainWindow, {
    type: 'error',
    title: `${APP_NAME} could not connect`,
    message: 'VikaTech is temporarily unavailable.',
    detail: `${errorDescription || 'Check your internet connection and try again.'}\n\nURL: ${START_URL}`,
    buttons: ['Retry', 'Close'],
    defaultId: 0,
    cancelId: 1,
  }).then(({ response }) => {
    if (response === 0 && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadURL(START_URL);
    }
  }).catch(() => {});
}

function requestKioskExit() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  dialog.showMessageBox(mainWindow, {
    type: 'question',
    title: `Exit ${APP_NAME}`,
    message: `Close the ${APP_NAME} app?`,
    detail: 'The MQTT controller and ESP32 services continue independently.',
    buttons: ['Cancel', 'Exit VikaTech'],
    defaultId: 0,
    cancelId: 0,
  }).then(({ response }) => {
    if (response === 1) {
      isQuitting = true;
      app.quit();
    }
  }).catch(() => {});
}

function iconPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'vikatech-icon.png')
    : path.join(__dirname, '..', 'public', 'icon-512.png');
}

function iconDataUrl() {
  if (iconDataUrlCache) return iconDataUrlCache;
  try {
    iconDataUrlCache = `data:image/png;base64,${fs.readFileSync(iconPath()).toString('base64')}`;
  } catch {
    iconDataUrlCache = '';
  }
  return iconDataUrlCache;
}

/*
function installBrandedTitleBar() {
  if (!mainWindow || mainWindow.isDestroyed() || process.platform !== 'win32' || IS_KIOSK) return;

  const titleBarData = JSON.stringify({
    appName: APP_NAME,
    subtitle: 'Smart Home Automation',
    version: `v${app.getVersion()}`,
    icon: iconDataUrl(),
    height: TITLEBAR_HEIGHT,
  });

  const script = `
    (() => {
      const data = ${titleBarData};
      const styleId = 'vikatech-desktop-titlebar-style';
      const barId = 'vikatech-desktop-titlebar';
      let style = document.getElementById(styleId);
      if (!style) {
        style = document.createElement('style');
        style.id = styleId;
        document.head.appendChild(style);
      }
      style.textContent = \\`
        :root { --vikatech-titlebar-height: \\${data.height}px; }
        body { padding-top: var(--vikatech-titlebar-height) !important; }
        #vikatech-desktop-titlebar {
          position: fixed;
          inset: 0 0 auto 0;
          height: var(--vikatech-titlebar-height);
          z-index: 2147483647;
          display: flex;
          align-items: center;
          box-sizing: border-box;
          padding: 0 150px 0 14px;
          gap: 9px;
          overflow: hidden;
          background: #0b0d12;
          border-bottom: 1px solid rgba(255, 255, 255, 0.08);
          color: #f7f8fb;
          font-family: Inter, "Segoe UI", sans-serif;
          font-size: 12px;
          letter-spacing: 0.02em;
          user-select: none;
          -webkit-app-region: drag;
        }
        #vikatech-desktop-titlebar .vikatech-titlebar-logo {
          width: 21px;
          height: 21px;
          flex: 0 0 21px;
          border-radius: 6px;
          object-fit: cover;
          box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.12);
        }
        #vikatech-desktop-titlebar .vikatech-titlebar-name {
          font-weight: 750;
          white-space: nowrap;
        }
        #vikatech-desktop-titlebar .vikatech-titlebar-divider {
          color: #667080;
          font-weight: 600;
        }
        #vikatech-desktop-titlebar .vikatech-titlebar-subtitle {
          color: #aab2c1;
          font-weight: 520;
          white-space: nowrap;
        }
        #vikatech-desktop-titlebar .vikatech-titlebar-version {
          margin-left: auto;
          padding: 4px 8px;
          border: 1px solid rgba(132, 229, 204, 0.25);
          border-radius: 999px;
          background: rgba(89, 203, 177, 0.11);
          color: #9de7d4;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.06em;
          white-space: nowrap;
        }
      \\`;

      let bar = document.getElementById(barId);
      if (!bar) {
        bar = document.createElement('div');
        bar.id = barId;
        document.body.appendChild(bar);
      }
      bar.replaceChildren();

      if (data.icon) {
        const logo = document.createElement('img');
        logo.className = 'vikatech-titlebar-logo';
        logo.alt = '';
        logo.src = data.icon;
        bar.appendChild(logo);
      }

      const name = document.createElement('span');
      name.className = 'vikatech-titlebar-name';
      name.textContent = data.appName;
      bar.appendChild(name);

      const divider = document.createElement('span');
      divider.className = 'vikatech-titlebar-divider';
      divider.textContent = '|';
      bar.appendChild(divider);

      const subtitle = document.createElement('span');
      subtitle.className = 'vikatech-titlebar-subtitle';
      subtitle.textContent = data.subtitle;
      bar.appendChild(subtitle);

      const version = document.createElement('span');
      version.className = 'vikatech-titlebar-version';
      version.textContent = data.version;
      bar.appendChild(version);
    })();
  `;

  mainWindow.webContents.executeJavaScript(script, true).catch(() => {});
}
*/

function installBrandedTitleBar() {
  if (!mainWindow || mainWindow.isDestroyed() || process.platform !== 'win32' || IS_KIOSK) return;

  const titleBarCss = [
    `:root { --vikatech-titlebar-height: ${TITLEBAR_HEIGHT}px; }`,
    'body { padding-top: var(--vikatech-titlebar-height) !important; box-sizing: border-box; }',
    'main.fixed.inset-0 { top: var(--vikatech-titlebar-height) !important; bottom: auto !important; height: calc(100dvh - var(--vikatech-titlebar-height)) !important; }',
    '.desktop-shell-header { top: var(--vikatech-titlebar-height) !important; }',
    'aside[aria-label="Desktop navigation sidebar"] { top: var(--vikatech-titlebar-height) !important; height: calc(100vh - var(--vikatech-titlebar-height)) !important; }',
    'header.fixed.top-0 { top: var(--vikatech-titlebar-height) !important; }',
    '.vt-desktop-drawer { top: var(--vikatech-titlebar-height) !important; height: calc(100vh - var(--vikatech-titlebar-height)) !important; }',
    '#vikatech-desktop-titlebar {',
    '  position: fixed;',
    '  inset: 0 0 auto 0;',
    '  height: var(--vikatech-titlebar-height);',
    '  z-index: 2147483647;',
    '  display: flex;',
    '  align-items: center;',
    '  box-sizing: border-box;',
    '  padding: 0 8px 0 14px;',
    '  gap: 9px;',
    '  overflow: hidden;',
    '  background: #0b0d12;',
    '  border-bottom: 1px solid rgba(255, 255, 255, 0.08);',
    '  color: #f7f8fb;',
    '  font-family: "Segoe UI Variable", "Segoe UI", system-ui, sans-serif;',
    '  font-size: 12px;',
    '  letter-spacing: 0.02em;',
    '  user-select: none;',
    '  -webkit-app-region: drag;',
    '}',
    '#vikatech-desktop-titlebar .vikatech-titlebar-logo {',
    '  width: 21px;',
    '  height: 21px;',
    '  flex: 0 0 21px;',
    '  border-radius: 6px;',
    '  object-fit: cover;',
    '  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.12);',
    '}',
    '#vikatech-desktop-titlebar .vikatech-titlebar-name {',
    '  font-weight: 750;',
    '  white-space: nowrap;',
    '}',
    '#vikatech-desktop-titlebar .vikatech-titlebar-divider {',
    '  color: #667080;',
    '  font-weight: 600;',
    '}',
    '#vikatech-desktop-titlebar .vikatech-titlebar-subtitle {',
    '  color: #aab2c1;',
    '  font-weight: 520;',
    '  white-space: nowrap;',
    '}',
    '#vikatech-desktop-titlebar .vikatech-titlebar-version {',
    '  margin-left: auto;',
    '  padding: 4px 8px;',
    '  border: 1px solid rgba(132, 229, 204, 0.25);',
    '  border-radius: 999px;',
    '  background: rgba(89, 203, 177, 0.11);',
    '  color: #9de7d4;',
    '  font-size: 10px;',
    '  font-weight: 700;',
    '  letter-spacing: 0.06em;',
    '  white-space: nowrap;',
    '}',
    '#vikatech-desktop-titlebar .vikatech-titlebar-controls {',
    '  display: flex;',
    '  align-self: stretch;',
    '  align-items: center;',
    '  margin-left: 10px;',
    '  -webkit-app-region: no-drag;',
    '}',
    '#vikatech-desktop-titlebar .vikatech-titlebar-control {',
    '  width: 44px;',
    '  height: 100%;',
    '  display: inline-flex;',
    '  align-items: center;',
    '  justify-content: center;',
    '  border: 0;',
    '  background: transparent;',
    '  color: #aab2c1;',
    '  cursor: pointer;',
    '  -webkit-app-region: no-drag;',
    '}',
    '#vikatech-desktop-titlebar .vikatech-titlebar-control:hover {',
    '  background: rgba(255, 255, 255, 0.08);',
    '  color: #ffffff;',
    '}',
    '#vikatech-desktop-titlebar .vikatech-titlebar-control[data-vt-window-action="close"]:hover {',
    '  background: #e5484d;',
    '  color: #ffffff;',
    '}',
    '#vikatech-desktop-titlebar .vikatech-titlebar-control:focus-visible {',
    '  outline: 2px solid #9de7d4;',
    '  outline-offset: -4px;',
    '}',
  ].join('\n');

  const titleBarData = JSON.stringify({
    appName: APP_NAME,
    subtitle: 'Smart Home Automation',
    version: `v${app.getVersion()}`,
    icon: iconDataUrl(),
  });

  const script = `
    (() => {
      const data = ${titleBarData};
      const styleId = 'vikatech-desktop-titlebar-style';
      const barId = 'vikatech-desktop-titlebar';
      let style = document.getElementById(styleId);
      if (!style) {
        style = document.createElement('style');
        style.id = styleId;
        document.head.appendChild(style);
      }
      style.textContent = ${JSON.stringify(titleBarCss)};

      let bar = document.getElementById(barId);
      if (!bar) {
        bar = document.createElement('div');
        bar.id = barId;
        document.body.appendChild(bar);
      }
      bar.replaceChildren();

      if (data.icon) {
        const logo = document.createElement('img');
        logo.className = 'vikatech-titlebar-logo';
        logo.alt = '';
        logo.src = data.icon;
        bar.appendChild(logo);
      }

      const name = document.createElement('span');
      name.className = 'vikatech-titlebar-name';
      name.textContent = data.appName;
      bar.appendChild(name);

      const divider = document.createElement('span');
      divider.className = 'vikatech-titlebar-divider';
      divider.textContent = '|';
      bar.appendChild(divider);

      const subtitle = document.createElement('span');
      subtitle.className = 'vikatech-titlebar-subtitle';
      subtitle.textContent = data.subtitle;
      bar.appendChild(subtitle);

      const version = document.createElement('span');
      version.className = 'vikatech-titlebar-version';
      version.textContent = data.version;
      bar.appendChild(version);

      const controls = document.createElement('div');
      controls.className = 'vikatech-titlebar-controls';
      const controlIcons = {
        minimize: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 8h10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
        maximize: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="3.25" y="3.25" width="9.5" height="9.5" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
        restore: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M5.25 5.25h7.5v7.5h-7.5zM3.25 10.75V3.25h7.5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>',
        close: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
      };
      const controlLabels = {
        minimize: 'Minimize VikaTech',
        maximize: 'Maximize VikaTech',
        close: 'Close VikaTech',
      };
      ['minimize', 'maximize', 'close'].forEach((action) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'vikatech-titlebar-control';
        button.dataset.vtWindowAction = action;
        button.title = controlLabels[action];
        button.setAttribute('aria-label', controlLabels[action]);
        button.innerHTML = controlIcons[action];
        controls.appendChild(button);
      });
      bar.appendChild(controls);

      const windowControls = window.vikatechDesktop?.windowControls;
      const maximizeButton = controls.querySelector('[data-vt-window-action="maximize"]');
      const syncMaximizeIcon = (state) => {
        if (!maximizeButton) return;
        const maximized = Boolean(state?.maximized);
        maximizeButton.innerHTML = maximized ? controlIcons.restore : controlIcons.maximize;
        maximizeButton.title = maximized ? 'Restore VikaTech' : 'Maximize VikaTech';
        maximizeButton.setAttribute('aria-label', maximizeButton.title);
      };

      if (windowControls) {
        windowControls.isMaximized().then((maximized) => syncMaximizeIcon({ maximized })).catch(() => {});
        windowControls.onStateChange(syncMaximizeIcon);
      }

      if (!bar.dataset.vtWindowControlsBound) {
        bar.addEventListener('click', (event) => {
          const button = event.target.closest('[data-vt-window-action]');
          if (!button || !window.vikatechDesktop?.windowControls) return;
          const action = button.dataset.vtWindowAction;
          if (action === 'minimize') window.vikatechDesktop.windowControls.minimize();
          if (action === 'maximize') window.vikatechDesktop.windowControls.toggleMaximize();
          if (action === 'close') window.vikatechDesktop.windowControls.close();
        });
        bar.addEventListener('dblclick', (event) => {
          if (event.target.closest('[data-vt-window-action]')) return;
          window.vikatechDesktop?.windowControls?.toggleMaximize();
        });
        bar.dataset.vtWindowControlsBound = 'true';
      }
    })();
  `;

  mainWindow.webContents.executeJavaScript(script, true).catch(() => {});
}

function focusMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
}

function showAbout() {
  const owner = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
  dialog.showMessageBox(owner, {
    type: 'info',
    title: `About ${APP_NAME}`,
    message: APP_NAME,
    detail: `VikaTech desktop app\nVersion ${app.getVersion()}\n\nYour VikaTech dashboard runs in this Windows app.`,
    buttons: ['OK'],
  }).catch(() => {});
}

function quitVikaTech() {
  if (IS_KIOSK && !isQuitting) {
    requestKioskExit();
    return;
  }
  isQuitting = true;
  app.quit();
}

function restartVikaTech() {
  isQuitting = true;
  const relaunchArgs = process.argv.slice(1).filter((argument) => !argument.startsWith('--task='));
  app.relaunch({ args: relaunchArgs });
  app.exit(0);
}

function getTask(args = process.argv) {
  const taskArgument = args.find((argument) => typeof argument === 'string' && argument.startsWith('--task='));
  return taskArgument ? taskArgument.slice('--task='.length) : null;
}

function getTaskArguments(task) {
  if (app.isPackaged) return `--task=${task}`;
  return `"${app.getAppPath()}" --task=${task}`;
}

function configureTaskbarTasks() {
  if (process.platform !== 'win32' || typeof app.setUserTasks !== 'function') return;

  const task = (name, title, description) => ({
    program: process.execPath,
    arguments: getTaskArguments(name),
    iconPath: process.execPath,
    iconIndex: 0,
    title,
    description,
  });

  try {
    app.setUserTasks([
      task('open', 'Open VikaTech', 'Open the VikaTech dashboard'),
      task('check-for-updates', `Check for updates (v${app.getVersion()})`, 'Look for a newer VikaTech desktop version'),
      task('about', `About VikaTech v${app.getVersion()}`, 'View the installed VikaTech version'),
      task('restart', 'Restart VikaTech', 'Restart the VikaTech desktop app'),
      task('quit', 'Quit VikaTech', 'Close the VikaTech desktop app'),
    ]);
  } catch {
    // Jump List support varies slightly between Windows versions.
  }
}

function createTray() {
  if (process.platform !== 'win32' || tray) return;

  const trayIcon = nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 });
  tray = new Tray(trayIcon);
  tray.setToolTip(`${APP_NAME} v${app.getVersion()}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open VikaTech', click: focusMainWindow },
    { label: 'Check for updates', click: () => checkForUpdates(true) },
    { label: `About VikaTech v${app.getVersion()}`, click: showAbout },
    { type: 'separator' },
    { label: 'Restart VikaTech', click: restartVikaTech },
    { label: 'Quit VikaTech', click: quitVikaTech },
  ]));
  tray.on('click', focusMainWindow);
  tray.on('double-click', focusMainWindow);
}

function fetchJson(url, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    const target = safeUrl(url);
    if (!target || target.protocol !== 'https:') {
      reject(new Error('The update URL must use HTTPS.'));
      return;
    }

    const request = https.get(target, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `${APP_NAME}/${app.getVersion()}`,
      },
    }, (response) => {
      const statusCode = response.statusCode || 0;
      const location = response.headers.location;
      if (statusCode >= 300 && statusCode < 400 && location && redirectCount < 3) {
        response.resume();
        fetchJson(new URL(location, target).toString(), redirectCount + 1).then(resolve, reject);
        return;
      }

      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => {
        if (statusCode === 404) {
          resolve({ __notFound: true });
          return;
        }
        if (statusCode < 200 || statusCode >= 300) {
          reject(new Error(`Update service returned HTTP ${statusCode}.`));
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch {
          reject(new Error('Update service returned invalid JSON.'));
        }
      });
    });

    request.setTimeout(8000, () => request.destroy(new Error('Update check timed out.')));
    request.on('error', reject);
  });
}

function versionParts(value) {
  const match = String(value || '').match(/(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  return match ? [match[1], match[2] || '0', match[3] || '0'].map(Number) : null;
}

function isNewerVersion(candidate, current) {
  const candidateParts = versionParts(candidate);
  const currentParts = versionParts(current);
  if (!candidateParts || !currentParts) return false;
  for (let index = 0; index < candidateParts.length; index += 1) {
    if (candidateParts[index] !== currentParts[index]) {
      return candidateParts[index] > currentParts[index];
    }
  }
  return false;
}

function releaseInfo(release) {
  if (!release || release.draft || release.prerelease) return null;
  const version = String(release.tag_name || release.name || '').trim();
  if (!isNewerVersion(version, app.getVersion())) return null;

  const installer = Array.isArray(release.assets)
    ? release.assets.find((asset) => /VikaTech-Setup-.*\.exe$/i.test(asset.name || ''))
    : null;
  const downloadUrl = installer?.browser_download_url || release.html_url;
  if (!downloadUrl) return null;

  return {
    version: version.startsWith('v') ? version : `v${version}`,
    name: String(release.name || `VikaTech ${version}`).trim(),
    downloadUrl,
    releaseUrl: release.html_url || downloadUrl,
  };
}

function showUpdateToast(update) {
  if (!Notification.isSupported()) return;
  if (lastNotifiedUpdate === update.version) return;
  lastNotifiedUpdate = update.version;

  const notification = new Notification({
    title: `${APP_NAME} update available`,
    body: `${update.name} (${update.version}) is ready. Click to install it.`,
    icon: iconPath(),
  });
  notification.on('click', () => downloadAndInstallUpdate(update, { confirm: true }).catch(() => {}));
  notification.show();
}

function downloadFile(url, destination, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    const target = safeUrl(url);
    if (!target || target.protocol !== 'https:') {
      reject(new Error('The update download URL must use HTTPS.'));
      return;
    }

    const request = https.get(target, {
      headers: {
        Accept: 'application/octet-stream',
        'User-Agent': `${APP_NAME}/${app.getVersion()}`,
      },
    }, (response) => {
      const statusCode = response.statusCode || 0;
      const location = response.headers.location;
      if (statusCode >= 300 && statusCode < 400 && location && redirectCount < 5) {
        response.resume();
        downloadFile(new URL(location, target).toString(), destination, redirectCount + 1).then(resolve, reject);
        return;
      }
      if (statusCode < 200 || statusCode >= 300) {
        response.resume();
        reject(new Error(`Update download returned HTTP ${statusCode}.`));
        return;
      }

      const file = fs.createWriteStream(destination);
      const fail = (error) => {
        file.destroy();
        fs.rm(destination, { force: true }, () => {});
        reject(error);
      };
      response.on('error', fail);
      file.on('error', fail);
      file.on('finish', () => file.close(() => resolve(destination)));
      response.pipe(file);
    });

    request.setTimeout(120000, () => request.destroy(new Error('Update download timed out.')));
    request.on('error', reject);
  });
}

function quotePowerShell(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function updateInstallerPath(update) {
  const fileName = `VikaTech-update-${update.version.replace(/[^a-z0-9.-]/gi, '_')}.exe`;
  return path.join(app.getPath('temp'), fileName);
}

function hasCompleteUpdateInstaller(installerPath) {
  try {
    const stats = fs.statSync(installerPath);
    return stats.isFile() && stats.size > 1024 * 1024;
  } catch {
    return false;
  }
}

function scheduleInstallerInstall(installerPath) {
  if (process.platform !== 'win32') {
    return shell.openPath(installerPath).then((error) => {
      if (error) throw new Error(error);
    });
  }

  const tempPath = app.getPath('temp');
  const scriptPath = path.join(tempPath, `vikatech-update-${Date.now()}.ps1`);
  const logPath = path.join(tempPath, 'vikatech-update-error.log');
  const appPath = process.execPath;
  const script = [
    "$ErrorActionPreference = 'Stop'",
    `$installerPath = ${quotePowerShell(installerPath)}`,
    `$appPath = ${quotePowerShell(appPath)}`,
    `$scriptPath = ${quotePowerShell(scriptPath)}`,
    `$logPath = ${quotePowerShell(logPath)}`,
    'Start-Sleep -Seconds 2',
    'try {',
    '  if (-not (Test-Path -LiteralPath $installerPath -PathType Leaf)) { throw "The downloaded installer is missing: $installerPath" }',
    "  $install = Start-Process -FilePath $installerPath -ArgumentList '/S' -Wait -PassThru",
    '  if ($install.ExitCode -ne 0) { throw "The installer exited with code $($install.ExitCode)." }',
    '  Start-Process -FilePath $appPath',
    '  Remove-Item -LiteralPath $installerPath -Force -ErrorAction SilentlyContinue',
    '} catch {',
    '  $_ | Out-String | Set-Content -LiteralPath $logPath -Encoding UTF8',
    '  try {',
    "    Add-Type -AssemblyName PresentationFramework",
    '    [System.Windows.MessageBox]::Show("The VikaTech update did not finish. Your current version will reopen. Details: $logPath", "VikaTech update") | Out-Null',
    '  } catch {}',
    '  if (Test-Path -LiteralPath $appPath -PathType Leaf) { Start-Process -FilePath $appPath }',
    '}',
    'Start-Sleep -Milliseconds 500',
    'Remove-Item -LiteralPath $scriptPath -Force -ErrorAction SilentlyContinue',
  ].join('\r\n');
  fs.writeFileSync(scriptPath, script, 'utf8');
  return new Promise((resolve, reject) => {
    let updater;
    try {
      updater = spawn('powershell.exe', [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        scriptPath,
      ], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
    } catch (error) {
      fs.rm(scriptPath, { force: true }, () => {});
      reject(error);
      return;
    }

    updater.once('error', (error) => {
      fs.rm(scriptPath, { force: true }, () => {});
      reject(error);
    });
    updater.once('spawn', () => {
      updater.unref();
      isQuitting = true;
      app.quit();
      resolve();
    });
  });
}

async function downloadAndInstallUpdate(update, { confirm = true } = {}) {
  if (updateDownloadInFlight) return;
  if (!update?.downloadUrl) return;
  updateDownloadInFlight = true;

  try {
    if (confirm) {
      const result = await dialog.showMessageBox(mainWindow, {
        type: 'info',
        title: `${APP_NAME} update available`,
        message: `${update.name} (${update.version}) is available.`,
        detail: 'VikaTech will download the update privately, close, install it, and reopen automatically.',
        buttons: ['Download and install', 'Later'],
        defaultId: 0,
        cancelId: 1,
      });
      if (result.response !== 0) return;
    }

    const installerPath = updateInstallerPath(update);
    const alreadyDownloaded = hasCompleteUpdateInstaller(installerPath);

    if (!alreadyDownloaded && Notification.isSupported()) {
      new Notification({
        title: `${APP_NAME} update`,
        body: `Downloading ${update.version} in the background…`,
        icon: iconPath(),
      }).show();
    }

    if (!alreadyDownloaded) {
      await downloadFile(update.downloadUrl, installerPath);
    }

    const result = await dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: `${APP_NAME} update ready`,
      message: alreadyDownloaded ? `${update.name} is ready to install.` : `${update.name} has been downloaded.`,
      detail: 'VikaTech will close briefly, install the update, and reopen automatically. The temporary installer is removed after installation.',
      buttons: ['Install now', 'Later'],
      defaultId: 0,
      cancelId: 1,
    });
    if (result.response === 0) await scheduleInstallerInstall(installerPath);
  } catch (error) {
    dialog.showMessageBox(mainWindow, {
      type: 'warning',
      title: `${APP_NAME} update failed`,
      message: 'The update could not be installed automatically.',
      detail: error.message || 'Check your internet connection and try again.',
      buttons: ['OK'],
    }).catch(() => {});
  } finally {
    updateDownloadInFlight = false;
  }
}

async function checkForUpdates(interactive = false) {
  if (updateCheckInFlight) return;
  updateCheckInFlight = true;

  try {
    const release = await fetchJson(UPDATE_URL);
    if (release?.__notFound) {
      if (interactive) {
        dialog.showMessageBox(mainWindow, {
          type: 'info',
          title: `${APP_NAME} updates`,
          message: 'No desktop release has been published yet.',
          detail: 'Create a GitHub Release and attach the VikaTech installer. This app will detect it automatically afterward.',
          buttons: ['OK'],
        }).catch(() => {});
      }
      return;
    }
    const update = releaseInfo(release);
    if (!update) {
      if (interactive) {
        dialog.showMessageBox(mainWindow, {
          type: 'info',
          title: `${APP_NAME} is up to date`,
          message: `You are using ${APP_NAME} v${app.getVersion()}.`,
          detail: 'No newer desktop version is available right now.',
          buttons: ['OK'],
        }).catch(() => {});
      }
      return;
    }

    if (!interactive) {
      showUpdateToast(update);
      return;
    }

    await downloadAndInstallUpdate(update, { confirm: true });
  } catch (error) {
    if (interactive) {
      dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: `${APP_NAME} update check failed`,
        message: 'Could not check for a desktop update.',
        detail: error.message || 'Check your internet connection and try again.',
        buttons: ['OK'],
      }).catch(() => {});
    }
  } finally {
    updateCheckInFlight = false;
  }
}

function runTask(task) {
  switch (task) {
    case 'open':
      focusMainWindow();
      break;
    case 'check-for-updates':
      checkForUpdates(true);
      break;
    case 'about':
      showAbout();
      break;
    case 'restart':
      restartVikaTech();
      break;
    case 'quit':
      quitVikaTech();
      break;
    default:
      break;
  }
}

function handleNavigation(event, navigationUrl, { inAuthWindow = false } = {}) {
  if (!inAuthWindow && isOAuthNavigation(navigationUrl)) {
    event.preventDefault();
    openAuthWindow(navigationUrl);
    return;
  }
  if (isAllowedUrl(navigationUrl)) return;
  event.preventDefault();
  if (!IS_KIOSK) shell.openExternal(navigationUrl).catch(() => {});
}

function openAuthWindow(url) {
  if (authWindow && !authWindow.isDestroyed()) {
    authWindow.loadURL(url).catch(() => {});
    authWindow.focus();
    return;
  }

  authWindow = new BrowserWindow({
    parent: mainWindow,
    title: `${APP_NAME} sign in`,
    width: 520,
    height: 760,
    minWidth: 420,
    minHeight: 560,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    icon: iconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: false,
    },
  });

  const openedAuthWindow = authWindow;
  let authRedirectHandled = false;
  let authOutcomeSent = false;
  const notifyOAuthStatus = (status, message = '') => {
    if (authOutcomeSent) return;
    authOutcomeSent = true;
    sendOAuthStatus(status, message);
  };

  const forwardAuthRedirect = (event, navigationUrl) => {
    if (isPrimaryAppUrl(navigationUrl)) {
      authRedirectHandled = true;
      notifyOAuthStatus('completed');
      event.preventDefault();
      if (!openedAuthWindow.isDestroyed()) openedAuthWindow.close();
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.loadURL(navigationUrl);
      return;
    }
    handleNavigation(event, navigationUrl, { inAuthWindow: true });
  };

  authWindow.webContents.on('will-navigate', forwardAuthRedirect);
  authWindow.webContents.on('will-redirect', forwardAuthRedirect);
  authWindow.webContents.setWindowOpenHandler(({ url: childUrl }) => {
    if (isAllowedUrl(childUrl)) authWindow.loadURL(childUrl).catch(() => {});
    return { action: 'deny' };
  });
  authWindow.on('closed', () => {
    if (!authRedirectHandled) notifyOAuthStatus('cancelled');
    authWindow = null;
  });
  authWindow.once('ready-to-show', () => {
    if (authWindow && !authWindow.isDestroyed()) authWindow.show();
  });
  openedAuthWindow.loadURL(url).catch((error) => {
    // Electron rejects the original loadURL promise when the OAuth callback is
    // intercepted and the temporary sign-in window is closed. That is a
    // successful login handoff, not a connection failure.
    if (authRedirectHandled || openedAuthWindow.isDestroyed()) return;
    notifyOAuthStatus('failed', error.message);
    if (authWindow === openedAuthWindow) authWindow = null;
    if (!openedAuthWindow.isDestroyed()) openedAuthWindow.close();
    showLoadError(error.message);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    title: WINDOW_TITLE,
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    show: false,
    frame: !IS_KIOSK,
    kiosk: IS_KIOSK,
    fullscreen: IS_KIOSK,
    autoHideMenuBar: true,
    backgroundColor: '#08090d',
    icon: iconPath(),
    ...(process.platform === 'win32' && !IS_KIOSK ? {
      titleBarStyle: 'hidden',
    } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !IS_KIOSK,
    },
  });

  const appSession = mainWindow.webContents.session;
  appSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const requestingUrl = details?.requestingUrl || webContents.getURL();
    const isDisplayCapture = permission === 'display-capture';
    const allowedPermission = ['notifications', 'media', 'geolocation', 'display-capture'].includes(permission);
    const allowedOrigin = isDisplayCapture
      ? isPrimaryAppUrl(requestingUrl)
      : isPrimaryAppUrl(requestingUrl) || isAllowedUrl(requestingUrl);
    callback(allowedPermission && allowedOrigin);
  });
  appSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    if (permission === 'display-capture') return isPrimaryAppUrl(requestingOrigin);
    return ['notifications', 'media', 'geolocation'].includes(permission) && isAllowedUrl(requestingOrigin);
  });
  appSession.setDisplayMediaRequestHandler(async (request, callback) => {
    if (
      !mainWindow || mainWindow.isDestroyed() ||
      !isPrimaryAppUrl(request.securityOrigin) ||
      !request.videoRequested ||
      !request.frame ||
      !isPrimaryAppUrl(request.frame.url)
    ) {
      callback(null);
      return;
    }

    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen', 'window'],
        thumbnailSize: { width: 240, height: 135 },
        fetchWindowIcons: true,
      });
      if (!sources.length || !mainWindow || mainWindow.isDestroyed()) {
        callback(null);
        return;
      }

      const labels = sources.map((source, index) => {
        const kind = source.id.startsWith('screen:') ? 'Screen' : 'Window';
        const name = (source.name || kind).replace(/[\r\n]+/g, ' ').slice(0, 100);
        return `${index + 1}. ${kind}: ${name}`;
      });
      const cancelIndex = labels.length;
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: 'question',
        title: 'Choose what to share',
        message: 'Choose a screen or window to share with your meeting participants.',
        detail: 'Screen capture starts only after you choose a source. You can stop presenting from the meeting toolbar.',
        buttons: [...labels, 'Cancel'],
        defaultId: 0,
        cancelId: cancelIndex,
        noLink: true,
      });
      if (response < 0 || response >= sources.length || mainWindow.isDestroyed()) {
        callback(null);
        return;
      }

      callback({ video: sources[response] });
    } catch (error) {
      console.warn('[VikaTech] Desktop screen sharing failed:', error?.message || error);
      callback(null);
    }
  });

  mainWindow.webContents.on('will-navigate', handleNavigation);
  mainWindow.webContents.on('will-redirect', handleNavigation);
  mainWindow.webContents.on('page-title-updated', (event) => {
    event.preventDefault();
    mainWindow.setTitle(WINDOW_TITLE);
  });
  mainWindow.webContents.on('did-finish-load', installBrandedTitleBar);
  mainWindow.on('maximize', sendWindowState);
  mainWindow.on('unmaximize', sendWindowState);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url === 'about:blank') return { action: 'deny' };
    if (isOAuthNavigation(url)) {
      openAuthWindow(url);
    } else if (isAllowedUrl(url)) {
      mainWindow.loadURL(url).catch(() => {});
    } else if (!IS_KIOSK) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  mainWindow.webContents.on('devtools-opened', () => {
    mainWindow.webContents.closeDevTools();
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    const key = String(input.key || '').toLowerCase();
    const devToolsShortcut = input.key === 'F12'
      || (input.control && input.shift && ['i', 'j', 'c'].includes(key));
    const kioskExitShortcut = IS_KIOSK && input.control && input.shift && key === 'q';
    if (devToolsShortcut) event.preventDefault();
    if (kioskExitShortcut) {
      event.preventDefault();
      requestKioskExit();
    }
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    if (
      errorCode === -3
      || !validatedURL
      || validatedURL === 'about:blank'
      || (errorCode === -2 && isOAuthNavigation(validatedURL))
    ) return;
    showLoadError(`${errorDescription} (${errorCode})`);
  });

  mainWindow.on('close', (event) => {
    if (IS_KIOSK && !isQuitting) {
      event.preventDefault();
      requestKioskExit();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Show the shell immediately so a slow remote page never looks like a frozen app.
  mainWindow.show();
  mainWindow.loadURL(START_URL).catch((error) => showLoadError(error.message));
}

if (appLock) {
  app.on('second-instance', (_event, commandLine) => {
    const task = getTask(commandLine);
    if (task) {
      runTask(task);
      return;
    }
    focusMainWindow();
  });

  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId('com.vikatech.desktop');
    // Google and Microsoft may reject an embedded-browser user agent. Keep the
    // normal Chromium identity while retaining the Electron security boundary.
    const chromiumUserAgent = session.defaultSession.getUserAgent().replace(/\sElectron\/[^\s]+/i, '');
    session.defaultSession.setUserAgent(chromiumUserAgent);
    configureTaskbarTasks();
    createTray();
    createWindow();
    setTimeout(() => checkForUpdates(false), 5000);
    updateTimer = setInterval(() => checkForUpdates(false), 6 * 60 * 60 * 1000);
    runTask(getTask(process.argv));
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
    if (updateTimer) clearInterval(updateTimer);
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

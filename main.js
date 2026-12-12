const {
  app,
  BrowserWindow,
  screen,
  Tray,
  Menu,
  ipcMain,
  nativeImage,
  shell,
  powerMonitor,
  Notification
} = require('electron');
const path = require('path');
const fs = require('fs');

// Allow gentle water chime to play on automatic reminders without prior window clicks
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Required on Windows 10/11 (non-Store builds) so native toast notifications are not silently dropped
if (process.platform === 'win32' && !process.windowsStore) {
  app.setAppUserModelId(app.isPackaged ? 'com.drippy.waterassistant' : process.execPath);
}

function getUnpackedAssetPath(...segments) {
  const asarPath = path.join(__dirname, ...segments);
  if (!app.isPackaged) return asarPath;
  const unpackedPath = asarPath.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
  return fs.existsSync(unpackedPath) ? unpackedPath : asarPath;
}

const VALID_INTERVALS = [1, 15, 30, 45, 60];
const DEFAULT_DAILY_GOAL_ML = 2000;
const MIN_DAILY_GOAL_ML = 250;
const MAX_DAILY_GOAL_ML = 10000;
const WATCHDOG_INTERVAL_MS = 10 * 1000;
const NOTIFICATION_REPEAT_MS = 30 * 1000;
const AUDIO_FALLBACK_TIMEOUT_MS = 800;
const ICON_PATH = getUnpackedAssetPath('assets', 'icon.ico');
const NOTIFICATION_ICON_PATH = getUnpackedAssetPath('assets', 'icon.png');
const MENU_ICON_16_PATH = getUnpackedAssetPath('assets', 'icon-16.png');
const MENU_ICON_32_PATH = getUnpackedAssetPath('assets', 'icon-32.png');
const settingsPath = path.join(app.getPath('userData'), 'drippy-settings.json');
let cachedTrayMenuIcon = null;

function getTrayMenuIcon() {
  if (cachedTrayMenuIcon) return cachedTrayMenuIcon;
  const icon = nativeImage.createEmpty();
  if (fs.existsSync(MENU_ICON_16_PATH)) {
    icon.addRepresentation({
      scaleFactor: 1.0,
      width: 16,
      height: 16,
      buffer: fs.readFileSync(MENU_ICON_16_PATH)
    });
  }
  if (fs.existsSync(MENU_ICON_32_PATH)) {
    icon.addRepresentation({
      scaleFactor: 2.0,
      width: 32,
      height: 32,
      buffer: fs.readFileSync(MENU_ICON_32_PATH)
    });
  }
  cachedTrayMenuIcon = icon.isEmpty() ? nativeImage.createFromPath(ICON_PATH).resize({ width: 16, height: 16 }) : icon;
  return cachedTrayMenuIcon;
}

let mainWindow = null;
let tray = null;
let activeNotification = null;
let reminderTimer = null;
let watchdogTimer = null;
let audioFallbackTimer = null;
let nextReminderAt = null;
let lastNotificationAt = 0;
let isReminderActive = false;
let isRendererReady = false;
let pendingAction = null; // null | { type: 'reminder', customText?: string } | { type: 'setup' }

function getTodayKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizeInterval(minutes) {
  return VALID_INTERVALS.includes(minutes) ? minutes : 30;
}

function normalizeDailyGoal(goalMl) {
  return Number.isInteger(goalMl) && goalMl >= MIN_DAILY_GOAL_ML && goalMl <= MAX_DAILY_GOAL_ML
    ? goalMl
    : DEFAULT_DAILY_GOAL_ML;
}

function loadSettings() {
  try {
    const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    return {
      intervalMinutes: normalizeInterval(settings.intervalMinutes),
      intakeMl: Number.isFinite(settings.intakeMl) && settings.intakeMl >= 0 ? settings.intakeMl : 0,
      dailyGoalMl: normalizeDailyGoal(settings.dailyGoalMl),
      intakeDate: typeof settings.intakeDate === 'string' ? settings.intakeDate : getTodayKey()
    };
  } catch {
    return {
      intervalMinutes: 30,
      intakeMl: 0,
      dailyGoalMl: DEFAULT_DAILY_GOAL_ML,
      intakeDate: getTodayKey()
    };
  }
}

let appSettings = loadSettings();

function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
    fs.writeFileSync(settingsPath, JSON.stringify(appSettings, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to save settings:', err);
  }
}

function syncDailyIntake() {
  const today = getTodayKey();
  if (appSettings.intakeDate !== today) {
    appSettings.intakeDate = today;
    appSettings.intakeMl = 0;
    saveSettings();
  }
}

syncDailyIntake();

function formatClockTime(timestamp) {
  return new Date(timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatRemainingText() {
  if (isReminderActive) {
    return 'Water alert active — click Drink Water (+250ml)';
  }
  if (!nextReminderAt) {
    return `Every ${appSettings.intervalMinutes}m`;
  }
  const remainingMs = Math.max(0, nextReminderAt - Date.now());
  const remainingMins = Math.ceil(remainingMs / 60000);
  const nextTimeStr = formatClockTime(nextReminderAt);
  if (remainingMins <= 1) {
    return `Next at ${nextTimeStr} (<1m)`;
  }
  return `Next at ${nextTimeStr} (${remainingMins}m)`;
}

function getReminderStatus() {
  return {
    nextReminderAt,
    isReminderActive,
    intervalMinutes: appSettings.intervalMinutes,
    systemTime: Date.now()
  };
}

function sendReminderStatus() {
  if (mainWindow && !mainWindow.isDestroyed() && isRendererReady) {
    mainWindow.webContents.send('reminder-status', getReminderStatus());
  }
}

function refreshTrayMenu() {
  if (tray && !tray.isDestroyed()) {
    tray.setContextMenu(buildTrayMenu());
  }
}

function updateTrayUI(rebuildMenu = false) {
  sendReminderStatus();
  if (!tray || tray.isDestroyed()) return;
  tray.setToolTip(
    `Drippy Water Assistant — ${appSettings.intakeMl} / ${appSettings.dailyGoalMl} ml • ${formatRemainingText()}`
  );
  if (rebuildMenu) {
    refreshTrayMenu();
  }
}

function clearAudioFallbackTimer() {
  if (audioFallbackTimer) {
    clearTimeout(audioFallbackTimer);
    audioFallbackTimer = null;
  }
}

function closeActiveNotification() {
  if (activeNotification) {
    activeNotification.close();
    activeNotification = null;
  }
}

function showSystemNotification(customText) {
  if (!Notification.isSupported()) return;

  closeActiveNotification();
  lastNotificationAt = Date.now();

  activeNotification = new Notification({
    title: '💧 Time to Drink Water!',
    body: customText || `Click "Drink Water (+250ml)" in Drippy to stop this reminder (${appSettings.intakeMl} / ${appSettings.dailyGoalMl} ml today).`,
    icon: NOTIFICATION_ICON_PATH,
    silent: true // Keeps Windows toast silent so it does not overlap Drippy's water chime
  });

  activeNotification.on('click', () => {
    showWindowOnTop();
  });

  const notification = activeNotification;
  notification.on('close', () => {
    if (activeNotification === notification) activeNotification = null;
  });

  activeNotification.show();
}

function positionWindowForCurrentState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const bounds = mainWindow.getBounds();
  const display = screen.getDisplayMatching(bounds);
  const area = display ? display.workArea : screen.getPrimaryDisplay().workArea;
  const margin = 10;

  mainWindow.setPosition(
    area.x + area.width - bounds.width - margin,
    isReminderActive
      ? area.y + margin
      : area.y + area.height - bounds.height - margin
  );
}

function showWindowOnTop() {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  positionWindowForCurrentState();

  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.setAlwaysOnTop(true, 'screen-saver', 1);
  mainWindow.showInactive();
  mainWindow.moveTop();

  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setAlwaysOnTop(true, 'screen-saver', 1);
      mainWindow.moveTop();
    }
  }, 120);
}

function hideWindowToTray(delayMinutes = appSettings.intervalMinutes) {
  isReminderActive = false;
  clearAudioFallbackTimer();
  closeActiveNotification();

  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
    mainWindow.hide();
  }
  if (mainWindow && !mainWindow.isDestroyed() && isRendererReady) {
    mainWindow.webContents.send('popup-hidden');
  }
  scheduleReminder(delayMinutes);
}

function scheduleReminder(delayMinutes = appSettings.intervalMinutes) {
  const safeMinutes =
    Number.isFinite(delayMinutes) && delayMinutes > 0 && delayMinutes <= 120
      ? delayMinutes
      : appSettings.intervalMinutes;

  clearTimeout(reminderTimer);
  const delayMs = safeMinutes * 60 * 1000;
  nextReminderAt = Date.now() + delayMs;

  reminderTimer = setTimeout(() => {
    reminderTimer = null;
    triggerReminder();
  }, delayMs);

  updateTrayUI(true);
}

function startAudioFallbackGuard() {
  clearAudioFallbackTimer();
  audioFallbackTimer = setTimeout(() => {
    audioFallbackTimer = null;
    shell.beep();
  }, AUDIO_FALLBACK_TIMEOUT_MS);
}

function openSetupPopup() {
  if (isReminderActive) {
    triggerReminder();
    return;
  }

  if (!mainWindow || mainWindow.isDestroyed()) {
    pendingAction = { type: 'setup' };
    createWindow();
    return;
  }

  if (!isRendererReady) {
    pendingAction = { type: 'setup' };
    return;
  }

  pendingAction = null;
  showWindowOnTop();
  mainWindow.webContents.send('open-setup');
  updateTrayUI(true);
}

function triggerReminder(customText) {
  syncDailyIntake();
  clearTimeout(reminderTimer);
  reminderTimer = null;
  nextReminderAt = null;
  isReminderActive = true;

  if (!mainWindow || mainWindow.isDestroyed()) {
    pendingAction = { type: 'reminder', customText };
    createWindow();
    updateTrayUI(true);
    return;
  }

  if (!isRendererReady) {
    pendingAction = { type: 'reminder', customText };
    updateTrayUI(true);
    return;
  }

  pendingAction = null;

  showWindowOnTop();
  showSystemNotification(customText);

  mainWindow.webContents.setAudioMuted(false);
  mainWindow.webContents.send('trigger-reminder', customText);
  startAudioFallbackGuard();

  updateTrayUI(true);
}

function checkReminderDue() {
  syncDailyIntake();

  if (isReminderActive) {
    // Keep popup visible on top and re-notify periodically until user clicks Drink Water (+250ml)
    showWindowOnTop();
    if (Date.now() - lastNotificationAt >= NOTIFICATION_REPEAT_MS) {
      showSystemNotification();
    }
    updateTrayUI(false);
    return;
  }

  if (nextReminderAt !== null && Date.now() >= nextReminderAt) {
    triggerReminder();
  } else {
    updateTrayUI(false);
  }
}

function createWindow() {
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;
  const winWidth = 390;
  const winHeight = 620;

  isRendererReady = false;
  mainWindow = new BrowserWindow({
    width: winWidth,
    height: winHeight,
    x: x + width - winWidth - 10,
    y: y + height - winHeight - 10,
    icon: ICON_PATH,
    show: false,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    resizable: false,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).protocol !== 'file:') {
      event.preventDefault();
    }
  });

  mainWindow.on('close', (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      if (isReminderActive) {
        showWindowOnTop();
        if (isRendererReady) {
          mainWindow.webContents.send('alert-blocked-close');
        }
      } else {
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
          mainWindow.hide();
        }
        if (isRendererReady) {
          mainWindow.webContents.send('popup-hidden');
        }
        if (!reminderTimer && nextReminderAt === null) {
          scheduleReminder(appSettings.intervalMinutes);
        }
      }
    }
  });

  mainWindow.webContents.on('render-process-gone', () => {
    if (!app.isQuitting) {
      isRendererReady = false;
      if (isReminderActive) {
        pendingAction = { type: 'reminder' };
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.destroy();
      }
      mainWindow = null;
      createWindow();
    }
  });

  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.setAlwaysOnTop(true, 'screen-saver', 1);
  mainWindow.loadFile('index.html');
}

function setIntervalFromTray(minutes) {
  appSettings.intervalMinutes = normalizeInterval(minutes);
  saveSettings();
  if (mainWindow && !mainWindow.isDestroyed() && isRendererReady) {
    mainWindow.webContents.send('settings-updated', appSettings);
  }
  if (!isReminderActive) {
    scheduleReminder(appSettings.intervalMinutes);
  } else {
    updateTrayUI(true);
  }
}

function buildTrayMenu() {
  const menuIcon = getTrayMenuIcon();
  return Menu.buildFromTemplate([
    {
      label: `Drippy Water Assistant v${app.getVersion()}`,
      icon: menuIcon.isEmpty() ? undefined : menuIcon,
      enabled: false
    },
    {
      label: `🕒 System Time: ${formatClockTime(Date.now())}`,
      enabled: false
    },
    {
      label: `⏰ ${formatRemainingText()}`,
      enabled: false
    },
    { type: 'separator' },
    {
      label: '⚙️ Set Water Timer',
      click: () => openSetupPopup()
    },
    {
      label: '🥤 Drink Water (+250ml)',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed() && isRendererReady) {
          mainWindow.webContents.send('log-water-tray');
        }
      }
    },
    {
      label: '⏰ Reminder Interval',
      submenu: VALID_INTERVALS.map((mins) => ({
        label: mins === 1 ? 'Every 60 seconds (test)' : `Every ${mins} minutes`,
        type: 'radio',
        checked: appSettings.intervalMinutes === mins,
        click: () => setIntervalFromTray(mins)
      }))
    },
    { type: 'separator' },
    {
      label: 'Privacy Policy',
      click: () => {
        const policyPath = getUnpackedAssetPath('privacy-policy.html');
        shell.openPath(policyPath);
      }
    },
    { type: 'separator' },
    {
      label: 'Exit Drippy',
      click: () => {
        app.isQuitting = true;
        app.quit();
      }
    }
  ]);
}

function createTray() {
  tray = new Tray(ICON_PATH);
  updateTrayUI(true);

  tray.on('click', () => {
    if (isReminderActive) {
      triggerReminder();
    } else {
      openSetupPopup();
    }
  });

  tray.on('right-click', () => {
    refreshTrayMenu();
  });
}

ipcMain.on('renderer-ready', () => {
  isRendererReady = true;
  sendReminderStatus();
  if (pendingAction) {
    const action = pendingAction;
    pendingAction = null;
    if (action.type === 'reminder') {
      triggerReminder(action.customText);
    } else if (action.type === 'setup') {
      openSetupPopup();
    }
  }
});

ipcMain.on('show-window', () => {
  // triggerReminder() has already handled this alert
  if (isReminderActive) return;
  isReminderActive = true;
  clearTimeout(reminderTimer);
  reminderTimer = null;
  nextReminderAt = null;

  showWindowOnTop();
  showSystemNotification();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.setAudioMuted(false);
  }

  updateTrayUI(true);
});

ipcMain.on('show-setup-window', () => {
  if (isReminderActive) {
    showWindowOnTop();
    return;
  }
  showWindowOnTop();
  updateTrayUI(true);
});

ipcMain.on('hide-window', () => {
  isReminderActive = false;
  clearAudioFallbackTimer();
  closeActiveNotification();

  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
    mainWindow.hide();
  }
  if (!reminderTimer && nextReminderAt === null) {
    scheduleReminder(appSettings.intervalMinutes);
  } else {
    updateTrayUI(true);
  }
});

ipcMain.on('schedule-reminder', (_event, delayMinutes) => {
  isReminderActive = false;
  clearAudioFallbackTimer();
  closeActiveNotification();
  scheduleReminder(delayMinutes);
});

ipcMain.on('chime-played', () => {
  clearAudioFallbackTimer();
});

ipcMain.on('play-fallback-beep', () => {
  clearAudioFallbackTimer();
  shell.beep();
});

ipcMain.handle('get-settings', () => appSettings);

ipcMain.handle('get-reminder-status', () => getReminderStatus());

ipcMain.handle('save-settings', (_event, settings) => {
  if (!settings || typeof settings !== 'object') return appSettings;

  const previousInterval = appSettings.intervalMinutes;
  if (VALID_INTERVALS.includes(settings.intervalMinutes)) {
    appSettings.intervalMinutes = settings.intervalMinutes;
  }
  if (Number.isFinite(settings.intakeMl) && settings.intakeMl >= 0) {
    appSettings.intakeMl = settings.intakeMl;
  }
  if (Number.isInteger(settings.dailyGoalMl)
    && settings.dailyGoalMl >= MIN_DAILY_GOAL_ML
    && settings.dailyGoalMl <= MAX_DAILY_GOAL_ML) {
    appSettings.dailyGoalMl = settings.dailyGoalMl;
  }
  if (typeof settings.intakeDate === 'string') {
    appSettings.intakeDate = settings.intakeDate;
  }
  saveSettings();

  if (appSettings.intervalMinutes !== previousInterval && !isReminderActive) {
    scheduleReminder(appSettings.intervalMinutes);
  } else {
    updateTrayUI(true);
  }
  return appSettings;
});

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (isReminderActive) {
      triggerReminder();
    } else {
      openSetupPopup();
    }
  });

  app.whenReady().then(() => {
    createWindow();
    createTray();
    scheduleReminder();

    // Watchdog keeps active alerts persistent and prevents missed wakeups across sleep/lock
    watchdogTimer = setInterval(checkReminderDue, WATCHDOG_INTERVAL_MS);
    powerMonitor.on('resume', checkReminderDue);
    powerMonitor.on('unlock-screen', checkReminderDue);
  });
}

app.on('before-quit', () => {
  app.isQuitting = true;
  clearTimeout(reminderTimer);
  clearInterval(watchdogTimer);
  clearAudioFallbackTimer();
  closeActiveNotification();
});

app.on('window-all-closed', (e) => {
  e.preventDefault();
});
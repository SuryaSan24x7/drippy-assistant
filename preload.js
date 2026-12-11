const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  notifyReady: () => ipcRenderer.send('renderer-ready'),
  showWindow: () => ipcRenderer.send('show-window'),
  showSetupWindow: () => ipcRenderer.send('show-setup-window'),
  hideWindow: () => ipcRenderer.send('hide-window'),
  scheduleReminder: (delayMinutes) => ipcRenderer.send('schedule-reminder', delayMinutes),
  chimePlayed: () => ipcRenderer.send('chime-played'),
  playFallbackBeep: () => ipcRenderer.send('play-fallback-beep'),
  onTriggerReminder: (callback) => ipcRenderer.on('trigger-reminder', (_event, customText) => callback(customText)),
  onOpenSetup: (callback) => ipcRenderer.on('open-setup', () => callback()),
  onPopupHidden: (callback) => ipcRenderer.on('popup-hidden', () => callback()),
  onAlertBlockedClose: (callback) => ipcRenderer.on('alert-blocked-close', () => callback()),
  onLogWaterFromTray: (callback) => ipcRenderer.on('log-water-tray', () => callback()),
  onSettingsUpdated: (callback) => ipcRenderer.on('settings-updated', (_event, settings) => callback(settings)),
  onReminderStatus: (callback) => ipcRenderer.on('reminder-status', (_event, status) => callback(status)),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  getReminderStatus: () => ipcRenderer.invoke('get-reminder-status'),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings)
});
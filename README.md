
# Drippy Water Assistant

Drippy Water Assistant is a lightweight desktop hydration reminder for Windows. It stays quietly in the system tray and opens a friendly, animated reminder at a chosen interval.

## Features

- One-minute animated hydration reminders
- Configurable reminder intervals of 15, 30, 45, or 60 minutes
- Daily water intake tracking with a customizable 250–10,000 ml goal (default: 2,000 ml)
- Quick +250 ml water logging
- Snooze option for 15 minutes
- System tray controls
- Local-only settings and hydration data
- No account, analytics, advertising, or network requests

## Installation

### Microsoft Store (Recommended)

Install Drippy Water Assistant directly from the Microsoft Store:

**[Get Drippy Water Assistant – Microsoft Store](https://apps.microsoft.com/detail/9PD1CR12C1ZV?hl=en-us&gl=IN&ocid=pdpshare)**

### Build from Source

If you prefer to run the application from source, follow the development instructions below.

## Store Description

Stay hydrated while working on Windows. Drippy is a simple Clippy-style water break assistant that reminds you to take a short hydration break every 15, 30, 45, or 60 minutes.

When a reminder appears, log a 250 ml glass of water, snooze it for 15 minutes, change the reminder interval, or let it close automatically after one minute. Track your daily hydration progress against a customizable 250–10,000 ml target (default: 2,000 ml). Set a target that suits your needs; Drippy does not provide medical guidance.

Drippy runs unobtrusively from the system tray and stores your preferences and hydration progress only on your Windows device.

## Privacy

Drippy does not collect, transmit, sell, or share personal information. It does not use analytics, advertising, accounts, or third-party tracking.

See [privacy-policy.html](privacy-policy.html) for the full privacy policy.

## Development

Requirements:

- Windows 10 or later
- Node.js
- npm

```powershell
npm install
npm start
```

## Build

Build the Microsoft Store APPX package:

```powershell
npm run build:store
```

The package is generated in the `dist` directory.

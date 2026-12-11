# Microsoft Store submission

## Package

Run:

```powershell
npm ci
npm run build:store
```

The submission artifact is `dist/Drippy Water Assistant 1.0.4.appx`.

## Partner Center identity

The package is configured with the reserved Partner Center identity:

- `build.appx.identityName`: `SurajGyaneshwarWaghmare.DrippyWaterAssistant`
- `build.appx.publisher`: `CN=0D105C25-9E36-4AB0-A0D0-6456BDE2514A`
- `build.appx.applicationId`
- `build.appx.publisherDisplayName`

The publisher value must exactly match the publisher in the Partner Center certificate. Do not substitute a personal or test certificate for the Store package.

## Listing requirements

- Upload at least one 1366x768 or 3840x2160 screenshot.
- Upload the privacy policy URL. The packaged `privacy-policy.html` is an in-app copy and must also be publicly hosted for the Store listing.
- Use the support email `waghmaresuraj159@gmail.com`.
- Declare that the app does not register a Windows startup task.
- Declare that no personal data is collected or transmitted.

## Validation

Before upload, run:

```powershell
npm audit
npm run build:store
```

Then validate the package with the Windows App Certification Kit and test installation on a clean Windows 10/11 VM.

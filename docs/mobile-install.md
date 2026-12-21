# RADAR on a phone, and in other browsers

Draft from batch 08, phase 12. Nothing here is published to any store.

## The app (PWA)

- Android, Chrome: open https://radar-jobs.tech, then ⋮ menu → Add to Home screen → Install. The APK on /install
  does the same.
- iPhone and iPad, Safari: Share → Add to Home Screen.
- Windows and Mac, Chrome or Edge: the install icon in the address bar → Install.
- Offline, the installed app shows a small offline page (`public/sw.js`). Jobs always come from the network.

## Share a job to RADAR (Android)

Once RADAR is installed, it is in the share sheet. Share a job link from any app (LinkedIn, Gmail, a browser) to
RADAR: `/share` finds your match for that link and opens its Assist view. A job RADAR has not scored yet says so.

## Recon on a phone

Recon (internal name: scout) is in the dashboard's section row on a phone, as RECON with its count of new jobs, and in
the installed app's shortcuts. `/recon` shows one job at a time with YES, NO and LATER buttons.

## Assist (no extension needed)

`/assist/<match id>` lists RADAR's answers for that job's application form, each with COPY, and OPEN THE FORM.
Paste each answer, read it, and press the employer's Submit yourself.

The page also gives a bookmarklet. Saved as a bookmark and opened on a job page, it opens Assist for that job (it
only sends the page's address to RADAR; it fills nothing).

## The extension in other browsers

`npm run build` (or `node scripts/zip-extension.mjs`) writes two zips into `public/`:

| Browser      | File                        | Load it at                                                             |
| ------------ | --------------------------- | ---------------------------------------------------------------------- |
| Chrome       | radar-extension.zip         | chrome://extensions → Developer mode → Load unpacked                   |
| Edge         | radar-extension.zip         | edge://extensions → Developer mode → Load unpacked                     |
| Firefox 142+ | radar-extension-firefox.zip | about:debugging → This Firefox → Load Temporary Add-on → manifest.json |

The Firefox copy has the same files; its manifest runs `background.js` as a background script and carries the add-on
id `radar@radar-jobs.tech` and its data-collection declaration. A temporary add-on is removed when Firefox restarts;
keeping it needs Mozilla signing, which needs an add-ons account (not created).

Check the Firefox build (Mozilla's linter, MPL-2.0, run with npx and not installed in the project):

```sh
node scripts/zip-extension.mjs
mkdir -p /tmp/ff && cd /tmp/ff && unzip -o <repo>/public/radar-extension-firefox.zip
npx --yes web-ext@10.10.0 lint --source-dir /tmp/ff/radar-extension --no-config-discovery
```

On 2026-12-21 it reported 0 errors, 0 warnings, 0 notices.

## On a narrow window

Under 480 px wide the extension's panel is a sheet across the bottom of the screen, at most 60% of its height. It
still moves up past the page's Submit button and folds to its title bar. (Desktop Chrome and Firefox only: mobile
Chrome runs no extensions.)

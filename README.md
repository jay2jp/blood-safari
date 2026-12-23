# Snapshot Safari

A cute, no-combat 3D photo safari that teaches controller basics to someone new to games:
right stick camera, left stick walking, LT aim/zoom, RT half-pull focus and full-pull shutter.
The game rules are written in Blood and compiled to WebAssembly; `docs/game.js` draws the world
with Three.js (r128 from cdnjs) and reads the controller with the Gamepad API.

## Layout

- `logic/` Blood package: `lib.blood` (rules), `lib_tests.blood` (13 tests). Exports
  `safari_init`, `safari_step`, `safari_goto`, `safari_layout` (state layout v4, mirrored in `docs/game.js`).
- `docs/` the playable site and installable app (GitHub Pages serves this folder):
  `index.html`, `game.js`, `safari.wasm`, `manifest.webmanifest`, `sw.js` (offline cache), `icons/`.
- `tools/` `harness3d.js` renders screenshots headlessly (needs `npm i gl@8.1.6 three@0.128.0 @napi-rs/canvas` and `xvfb-run`),
  `icons.js` redraws the app icons.

## Levels

1. Look around: stand still, right stick swings the camera, A snaps.
2. Go for a walk: left stick walks where the camera faces, A snaps up close.
3. Zoom lens: friends on the pond's island; hold LT to aim and zoom, A snaps.
4. Focus and shutter: RT halfway to focus (ring turns green), all the way to snap.
5. Quick shots: meerkats pop up; missed ones come back with a longer window.

Y opens the scrapbook, B closes it, View shows a check panel. Keyboard: WASD walk, arrows look,
Q zoom, F half-pull, Space snap, Enter = A, 1-5 jump to a level.

## Build the Blood part

Blood 0.0.19. WebAssembly needs Clang 19+ (Clang 18 fails on `getelementptr nuw`); Clang 20 works:

    cd logic && blood test
    BLOOD_CC=clang-20 BLOOD_WASM_LD=wasm-ld-20 \
      blood build safari.root -o ../docs/safari.wasm --emit cdylib --target wasm32-unknown-unknown

After changing any file in `docs/`, bump `VERSION` in `docs/sw.js` so installed copies update.

## Put it on your Home Screen

1. On GitHub: repo Settings > Pages > Build and deployment > Deploy from a branch > `main`, folder `/docs` > Save.
2. Wait for the site (https://jay2jp.github.io/blood-safari/), open it in Safari on the iPhone.
3. Share button > Add to Home Screen. It opens full screen, landscape, and plays offline after the first visit.

## iPhone app (TestFlight, no Mac needed)

The Home Screen web app doesn't get the controller on iOS, so `ios/` wraps the same web game
in a small native app: a full-screen web view plus Apple's GameController framework, which
passes the Backbone's sticks, triggers and buttons to the page as `window.__nativePad`.
GitHub's Mac runners build it; there is no Xcode project in the repo (XcodeGen makes it).

- `ios/project.yml` app spec (bundle ID `com.jay2jp.bloodsafari`, landscape, iPhone, iOS 16+).
- `ios/BloodSafari/` Swift code and the app icon. `ios/prepare-web.sh` copies `docs/` in, with Three.js bundled.
- `.github/workflows/ios-build-check.yml` compiles for the simulator on each push (no signing, no upload).
- `.github/workflows/ios-testflight.yml` signs and uploads to TestFlight; it runs only when started by hand.

One-time setup in App Store Connect and GitHub:

1. Register the bundle ID `com.jay2jp.bloodsafari` (Certificates, Identifiers & Profiles > Identifiers), then create the app in App Store Connect with it.
2. Users and Access > Integrations > App Store Connect API > generate a Team key with the Admin role
   (cloud signing needs it). Download the .p8 file (it can only be downloaded once).
3. In this repo on GitHub: Settings > Secrets and variables > Actions > New repository secret, four times:
   `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` (paste the whole .p8 file), `APPLE_TEAM_ID`.
4. Actions > iOS app to TestFlight > Run workflow. When it's processed, install from the TestFlight app.

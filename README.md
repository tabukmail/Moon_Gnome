# Lua Moon

Lua Moon updates the GNOME desktop wallpaper to the Moon's current phase.
It uses NASA's hourly north-up imagery by default and includes an
approximate offline mode. If NASA cannot be reached, your current
wallpaper stays in place. No location access is needed.

## Build and install

The extension targets GNOME Shell 48. From the repository root, build a
ZIP with GNOME's packaging tool:

```sh
gnome-extensions pack --force \
  --extra-source=astronomy.js --extra-source=nasa.js --extra-source=frame-worker.js \
  --extra-source=quarter-times.js --extra-source=assets \
  --extra-source=COPYING --extra-source=CREDITS .
gnome-extensions install --force moon@lua.ac.shell-extension.zip
```

Sign out and back in, then enable **Lua Moon** in the Extensions app.
The first automatic refresh starts about 20 seconds after enablement. Open the extension preferences
to pause updates, switch to offline images, or refresh manually.

## Privacy and support

NASA mode selects the UTC hour from NASA’s Dial-a-Moon catalog and seeks
within the official unlabelled 3840 × 2160 video over HTTPS. It downloads
only the video data needed for the frame in a separate GJS process.
GNOME Shell receives one still image and never loads the video decoder. The system needs GStreamer with
HTTPS, MP4, H.264, JPEG and GstApp support; Lua Moon does not install plugins.
Offline mode makes no network requests. Lua Moon does not collect
location data or telemetry.

Report problems in [GitHub Issues](https://github.com/tabukmail/Moon_Gnome/issues).
Include your GNOME Shell version and the observed behavior.

Released under GPL-2.0-or-later. See [COPYING](COPYING) and
[CREDITS](CREDITS) for licensing and image sources.

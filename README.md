# Lua Moon

Lua Moon updates the GNOME desktop wallpaper to the Moon's current phase.
It uses NASA's hourly north-up imagery by default and includes an
approximate offline mode. If NASA cannot be reached, your current
wallpaper stays in place. No location access or extra packages are needed.

## Build and install

The extension targets GNOME Shell 48. From the repository root, build a
ZIP with GNOME's packaging tool:

```sh
gnome-extensions pack --force \
  --extra-source=astronomy.js --extra-source=nasa.js \
  --extra-source=quarter-times.js --extra-source=assets \
  --extra-source=COPYING --extra-source=CREDITS .
gnome-extensions install --force moon@lua.ac.shell-extension.zip
```

Sign out and back in, then enable **Lua Moon** in the Extensions app.
The first refresh starts automatically. Open the extension preferences
to pause updates, switch to offline images, or refresh manually.

## Privacy and support

NASA mode fetches the UTC hour and image files over HTTPS from NASA SVS.
Offline mode makes no network requests. Lua Moon does not collect
location data or telemetry.

Report problems in [GitHub Issues](https://github.com/tabukmail/Moon_Gnome/issues).
Include your GNOME Shell version and the observed behavior.

Released under GPL-2.0-or-later. See [COPYING](COPYING) and
[CREDITS](CREDITS) for licensing and image sources.

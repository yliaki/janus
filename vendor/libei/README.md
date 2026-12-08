# libei 1.3.901 (x86-64)

Used by `src/host/kbm.py` (`Game.keyboardMouse`) when the system has no
`libei.so.1`: a controller's keyboard/mouse input goes into the game's
gamescope through gamescope's libei socket, and gamescope draws the cursor.
Without libei Janus falls back to XTest, where the game gets the input but no
cursor is visible.

- `libei.so.1`: `usr/lib/x86_64-linux-gnu/libei.so.1.3.901` from Debian's
  `libei1_1.3.901-1_amd64.deb` (unmodified; needs glibc 2.17+, nothing else).
- Upstream: https://gitlab.freedesktop.org/libinput/libei (tag 1.3.901)
- Licence: MIT (Expat), see `copyright` (Debian's copyright file).

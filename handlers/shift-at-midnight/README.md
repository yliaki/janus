# Shift At Midnight handler

- `handler.js`: the settings; the header says what has been tested.
- `plugin/`: source of `payload/JanusShift.dll`, a BepInEx 6 (IL2CPP) plugin:
  each game is put on its own pad and keeps reading it without focus, the
  host invites the other players into its lobby, joiners press Ready, voice
  chat off, the first-run language list and story skipped, bigger menus and
  HUD, no Discord button, a frame cap.
  The publisher's EULA is accepted if it appears
  (never seen in testing). Build with `plugin/build.sh`.
  Licence: GPL-3.0+, like Janus.
- BepInEx is not shipped: the first launch downloads BepInExPack_IL2CPP
  6.0.755 from Thunderstore (BepInEx team, LGPL-2.1), sha256-pinned, into
  `~/.local/share/janus/mods/3722330/`.

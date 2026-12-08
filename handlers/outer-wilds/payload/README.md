# Outer Wilds handler payload

- `JanusQsbJoin/` — an OWML mod (Janus's own, GPL-3.0-or-later like Janus):
  in every game but the host's it fills Quantum Space Buddies' connect popup
  with 127.0.0.1 and connects by itself once the host is open to
  multiplayer. Source: `../plugin/JanusQsbJoin.cs`, built with
  `../plugin/build.sh` (mono-mcs) against the OWML-patched game.
- `JanusUiScale/` — Janus's Unity UI fit (`src/unity_uiscale/JanusUiScale.cs`,
  the code of `vendor/unity_uiscale/JanusUiScale.dll`) built as an OWML mod
  (`-define:OWML`, `../plugin/build.sh`): every menu and HUD canvas grows up
  to `$JANUS_UI_SCALE`, as far as it stays on screen, and a canvas cut off by
  a wide tile shrinks to fit.

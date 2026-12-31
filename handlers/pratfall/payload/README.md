# janus_coop

A Pratfall mod for the game's own mod loader (`mods/janus_coop`, AutoLoad).
`handler.js` copies it into each instance's mirror; the Steam install is not
written.

- Version 1.0, built from `../src/ModEntry.cs` with the .NET 8 SDK
  (`../build.sh`), against the installed game's `Pratfall.dll` (game
  1.4.0.R6385), `GodotSharp.dll` and `Facepunch.Steamworks.Win64.dll`
  (referenced only, not shipped).
- Licence: same as Janus. It contains no game or third-party code.

A game update that renames something the mod uses makes the game's mod loader
skip it silently (no auto host/join, small UI): rebuild with `../build.sh`, the
compiler names what changed.

The handler downloads gbe_fork release-2026_05_30 (`emu-win-release.7z`,
https://github.com/Detanup01/gbe_fork, LGPL-3.0, sha256-pinned) once and uses
`release/steamclient_experimental/steamclient64.dll` and
`steamclient_loader_x64.exe` from it (kept in Janus's data dir,
`mods/gbe_fork-2026_05_30/coldclient/`, shared with PAYDAY 2).
Why Gunfire Reborn needs them instead of Goldberg's steam_api64.dll: NOTES.md
"Gunfire Reborn".

`payload/inject/janus_uiscale.dll` = built from `src/il2cpp_uiscale/` (Janus's own
code, `src/il2cpp_uiscale/build.sh`); the loader injects it into the game (UI
scale + tile size).

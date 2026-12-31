# over the hill payload

`janus_oth.so`: LD_PRELOADed into the native Linux game (only the process
named `over the hill.x86_64` does anything with it).

- Source: `src/` (our own code, same licence as Janus). `src/uiscale.c` is a
  copy of Janus's `src/il2cpp_uiscale/uiscale.c` with four changes:
  the HUD's width cap (`MaxWidthController`) is recomputed with every factor,
  GC handles are pointer-sized (Unity 6; 32-bit handles crashed in
  `il2cpp_gchandle_free`), and neither the main menu's polaroid decorations,
  the sliding tutorial hints nor the lobby name tags over the cars limit
  the fit. `src/shim/windows.h` provides the few Win32 calls it uses.
- Build: `src/build.sh` (gcc). No third-party code or binaries. The script
  pins symbol versions so the library loads in Steam Linux Runtime sniper.
- Written against over the hill build 26.12.22_4754739 (Steam build 27598189),
  Unity 6000.0.75f1.
- Logs, in each player's isolated home: `janus_oth.log` (screens seen and what
  the mod did), `janus_uiscale.log`.
- While getting together the mod disables the game's input devices and shows
  its own cover (except player 1 on the region and area pages). It gives both
  back when everyone is in the room, when joining fails, or after a timeout
  (2 min without a room or host, 4 min waiting for players); the log says why
  ("menus back: ..."). The room is created private and hidden from the server
  browser once everyone is in; `janus_oth.log` has what the live session says
  ("session ...: visible= open= private=").

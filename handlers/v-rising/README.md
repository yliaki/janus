# V Rising

Split-screen co-op in one world, no online accounts needed. `handler.js`'s header says how it works.

- `payload/JanusVRising.dll`: our BepInEx 6 (IL2CPP) plugin, GPL-3.0+ like Janus. Source and build:
  `plugin/JanusVRising.cs`, `plugin/build.sh` (needs a .NET SDK 8 or newer, and the game started
  through Janus once: it compiles against the assemblies BepInEx makes from the game).
- `payload/janus_uiscale.dll`: Janus's UI fit for IL2CPP Unity games, from `src/il2cpp_uiscale/`
  (its `build.sh`, gcc-mingw-w64). GPL-3.0+.
- Downloaded at the first launch, not shipped: BepInExPack V Rising 1.733.2 (Thunderstore, LGPL-2.1),
  sha256-checked.

After a game update: the plugin's parts are patched in one by one, so one that no longer fits is
skipped (`-v` writes it to `BepInEx/LogOutput.log` in the mirror) and the rest keeps working. Rebuild
the plugin if the main menu no longer continues or joins by itself.

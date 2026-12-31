# Super Battle Golf payload

- `payload/JanusSbg.dll`: built from `JanusSbg.cs` with `build.sh <game>_Data/Managed`
  (.NET SDK 8, netstandard2.1). Janus's own code, Janus's licence. References the
  game's assemblies by name only; none are shipped.
- `payload/JanusUiScale.dll`: an unmodified copy of Janus's
  `vendor/unity_uiscale/JanusUiScale.dll` (source `src/unity_uiscale/`).
- BepInEx 5 and Doorstop come from Janus's `vendor/bepinex/linux_x64/`.

Built against game build 27511126 (Steam), 2026-12. The plugin uses game
internals (`BClientAuthenticator`, `BNetworkManager.SetTransport`, `MainMenu`,
`LobbyInitializationMenu`); after a game update check BepInEx/LogOutput.log for
"patch ... failed" and rebuild.

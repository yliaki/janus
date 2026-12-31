# CRACK payload

- `payload/JanusCrack.dll`: Janus's own BepInEx 5 plugin (auto-host, auto-join).
  Source `plugin/JanusCrack.cs`, built with `plugin/build.sh
  "<install>/CRACK_Data/Managed"` (Roslyn 4.11 from the .NET 8.0.428 SDK, or
  mcs). Same licence as Janus. References the game's and BepInEx's assemblies by
  name only.
- `payload/JanusUiScale.dll`: unchanged copy of Janus's
  `vendor/unity_uiscale/JanusUiScale.dll` (source `src/unity_uiscale/`), same
  licence as Janus. Copied because `Game.unityUiScale` is Proton-only.

BepInEx and Doorstop (Linux x64) come from Janus's `vendor/bepinex/`.

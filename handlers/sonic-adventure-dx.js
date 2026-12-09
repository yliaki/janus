// Sonic Adventure DX — the 2004 PC port (Steam), Windows, Proton. No
// online co-op: under Janus every player plays their own game, each in
// their own prefix (saves, settings). The game is started directly
// ("Sonic Adventure DX.exe"), not through the settings launcher
// (AppLauncher.exe).
//
// NOT WORKING YET (2026-12-09): "Sonic Adventure DX.exe" started directly
// crashes at once (access violation; it expects the launcher's config,
// system_config.xml etc. under AppData\SEGA\Sonic Adventure DX). The
// launcher (AppLauncher.exe, used for now) comes up (mouse only, default
// 320x200), but its Play button closed it without writing a config or
// starting the game. Next: find where the launcher writes its config and
// seed it per player (resolution = tile, windowed).
Game.appid = 71250;
Game.name = "Sonic Adventure DX";
Game.maxPlayers = 4;
Game.isolation = "full";
Game.borderless = false;
Game.exeName = "AppLauncher.exe";
Game.goldberg = true;              // per-player Steam identity; no relaunch through Steam
Game.launchMessage =
  "Sonic Adventure DX has no multiplayer: every player plays their own game.";

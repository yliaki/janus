// Sonic Frontiers — Hedgehog Engine 2, Windows, Proton. Single player
// only: under Janus every player plays their own game, each in their own
// prefix (saves and settings under AppData\Roaming\SEGA). The exe is
// Denuvo-protected (no SteamStub; obfuscated sections): it needs the real
// Steam client, and under Goldberg it stopped with "Unable to load library
// steamclient64.dll". So every instance runs on the real account.
// Validated 2026-12-09 (2 x 1920x540, Janus input): both start, each pad
// drives its own game through the first-start notices. The picture is 16:9
// (pillarboxed in a wide tile).
Game.appid = 1237320;
Game.minimumJanusVersion = "1.0.3";
Game.name = "Sonic Frontiers";
Game.maxPlayers = 4;
Game.isolation = "full";
Game.borderless = false;
Game.exeName = "SonicFrontiers.exe";
Game.goldberg = false;
Game.launchMessage =
  "Sonic Frontiers has no multiplayer: every player plays their own game.";

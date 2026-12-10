// Tiny Tina's Wonderlands — Unreal Engine 4 (Gearbox's Borderlands 3
// branch), Windows, Proton. Co-op goes through Gearbox's SHiFT / Epic
// Online Services. On the real account only one copy signs in (the
// second stayed at "Signing in" for good). Under Goldberg every copy signs
// in offline as its own player and reaches the main menu (EULA, Terms of
// Service and SHiFT name accepted with the pad), so each player can play
// their own game. Co-op over LAN (Social -> LAN, RB) NOT WORKING YET
// (2026-12-10): the copies list each other's game there, but joining
// first joins a SHiFT "group", which needs the online service, and times
// out ("Connection Error"). Next: find how the LAN join path can skip
// the group step. The game's own 2-player split screen also works.
Game.appid = 1286680;
Game.name = "Tiny Tina's Wonderlands";
Game.maxPlayers = 4;
Game.isolation = "full";
Game.borderless = false;
Game.goldberg = true;              // a Steam identity per player (sign-in)
Game.exeName = "Wonderlands.exe";
Game.launchMessage =
  "Every player plays their own game (playing together across the tiles " +
  "doesn't work yet). For two players in one game use the game's own " +
  "split screen: the second controller presses Start. First start: accept " +
  "the EULA and Terms of Service (D-pad left, A) and submit your name.";
Game.goldbergDisableLan = false;

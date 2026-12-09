// Tiny Tina's Wonderlands — Unreal Engine 4 (Gearbox's Borderlands 3
// branch), Windows, Proton. Co-op goes through Gearbox's SHiFT / Epic
// Online Services with a real Steam login. Tested 2026-12-09 (2 x
// 1920x540, Janus input): both copies start and fill their tiles; the
// first to sign in (EULA, Terms of Service, SHiFT name: all with the pad)
// reaches the main menu, the second stays at "Signing in" for good: one
// Steam/SHiFT account signs in only once. So Janus can't run two players
// here; the game's own 2-player split screen is the way (one window, the
// second controller presses Start). maxPlayers 1 until a way is found.
Game.appid = 1286680;
Game.name = "Tiny Tina's Wonderlands";
Game.maxPlayers = 1;
Game.isolation = "full";
Game.borderless = false;
Game.goldberg = false;
Game.exeName = "Wonderlands.exe";
Game.launchMessage =
  "Tiny Tina's Wonderlands signs in once per Steam account, so Janus runs " +
  "one copy. For two players use the game's own split screen: the second " +
  "controller presses Start in the game. First start: accept the EULA and " +
  "Terms of Service (D-pad left, A) and submit your SHiFT name.";

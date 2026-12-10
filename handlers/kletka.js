// KLETKA — Unreal Engine 5, native Linux build (KLETKA.sh ->
// KLETKA/Binaries/Linux/KLETKA-Linux-Shipping). Online subsystems: Steam
// (Goldberg here) or EOS (crossplay).
//
// - The binary must run from the mirror: UE takes its base dir from
//   /proc/self/exe, and KLETKA.sh even readlink -f's itself, so through the
//   mirror's symlinks every instance ran the Steam install's copy and loaded
//   the real libsteam_api.so + Steam's steamclient.so (2026-12-09: player 1
//   on the real Steam account, player 2's Steam init failed -> EOS, so the
//   two never saw each other's sessions). A real copy of the binary per
//   mirror (mirrorCopyInstead) started directly (buildCommand) loads the
//   mirror's Goldberg libsteam_api.so.
// - Joining, validated 2026-12-09 (2 x 1920x540, Steam = Goldberg on both,
//   "Active OSS: STEAM"): host PLAY -> HOST -> START -> YES; the other, in the
//   main menu, opens FRIENDS LIST (top right: "In game 1"), clicks the host
//   -> JOIN, and arrives in the host's elevator. FIND SESSIONS listed nothing
//   under Goldberg.
// - isolation "full": every player has their own home (~/.config/Epic/
//   KLETKA: settings, saves) and Goldberg identity.
Game.appid = 1699480;
Game.minimumJanusVersion = "1.0.3";
Game.name = "KLETKA";
Game.maxPlayers = 4;
Game.isolation = "full";
Game.borderless = false;
Game.goldberg = true;
Game.goldbergDisableLan = false;   // the instances find each other's Steam sessions
Game.goldbergInvites = true;
Game.launchMessage =
  "To play together: player 1 chooses PLAY, HOST, START (and YES). The " +
  "others open the FRIENDS LIST at the top right of the main menu, pick " +
  "player 1 and JOIN.";
Game.mirrorCopyInstead = ["KLETKA/Binaries/Linux/KLETKA-Linux-Shipping"];
Game.unrealUiScale = true;         // "UI scale" options (unreal.py)
// The menus already fill a 16:9 screen at the game's own size and the game
// keeps a 16:9 picture (pillarboxed in a 1920x540 tile): anything above 1.0
// cuts the Play menu off (1.25 tried, 2026-12-09). The UI scale option
// stays, defaulting to off (uiScaleDefault).
Game.uiScaleDefault = "1.0";

Game.buildCommand = function (ctx) {
  return [`${ctx.gameDir}/KLETKA/Binaries/Linux/KLETKA-Linux-Shipping`, "KLETKA"];
};

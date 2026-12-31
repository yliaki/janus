// Escape the Backrooms — Unreal Engine 4.27, Proton. Tested with Steam build
// 27108562, 2 players, controllers, 1920x540 and 960x1080 tiles (2026-12-30).
//
// The game's sessions are Epic Online Services (EOSPlus). EOS refuses
// Goldberg's Steam ticket ("You are currently offline", 1 player at most), and
// switching the online subsystem to Steam crashes the game at start. So our
// UE4SS mod (payload/ue4ss/Mods/JanusETB) skips the menus: player 1 opens the
// lobby as an IP listen server ("?listen?bIsLanMatch"), the others connect to
// 127.0.0.1 and ready up; player 1 only presses A on Start game. The mod also
// closes the intro, accepts the EULA (the owner said to) and scales the menus
// to the tile. It is copied with Janus's UE4SS (Game.resizeGame keeps UE4SS
// installed at any UI scale).
//
// Game.copyPrefix: with a shared (symlinked) prefix two Protons raced on
// drive_c/vrclient and one instance didn't start.
Game.appid = 1943950;
Game.minimumJanusVersion = "1.0.6";
Game.name = "Escape the Backrooms";
Game.maxPlayers = 4;
Game.hostPlayer = 1;
Game.hostNote = "Hosts the lobby and keeps the saved game";
Game.exeName = "Backrooms-Win64-Shipping.exe";
Game.isolation = "full";
Game.copyPrefix = true;
Game.borderless = false;
Game.goldberg = true;
Game.goldbergDisableLan = false;
Game.unrealUiScale = true;
Game.unrealUiFit = true;
// JanusETB scales the menus to the tile. Janus's per-screen fit enlarged them
// until the sides and bottom were cut off (it doesn't see all of this game's
// widgets), so its factor defaults to off.
Game.uiScaleDefault = "1.0";
Game.resizeGame = "unreal";

Janus.addOption("autoJoin", {
  label: "Start in the lobby",
  description: "On: player 1 opens a lobby by itself and the others join it " +
    "and ready up. Off: stay in the main menu (the game's own online menus " +
    "don't work in split screen).",
  type: "bool", default: true,
});

Game.launchMessage =
  "The lobby opens by itself and everyone joins and readies up. Player 1 " +
  "then presses A (Start game).";

var SHARE_DIR = "/tmp/janus-escape-the-backrooms";

Game.play = function (ctx) {
  Janus.mkdir(SHARE_DIR);
  if (ctx.instance === 1 && Janus.exists(SHARE_DIR + "/host")) {
    Janus.remove(SHARE_DIR + "/host");
  }
  ctx.env.JANUS_ETB_PLAYER = String(ctx.instance);
  ctx.env.JANUS_ETB_SHARE = "Z:" + (SHARE_DIR + "/host").replace(/\//g, "\\");
  ctx.env.JANUS_ETB_AUTOJOIN = ctx.options.autoJoin === false ? "0" : "1";
  ctx.gameArgs.push("-windowed", "-nosplash");
  if (ctx.width && ctx.height) {
    ctx.gameArgs.push("-ResX=" + ctx.width, "-ResY=" + ctx.height);
  }
};

// Line in the profile menus: how many story saves the profile has as host.
Game.profileInfo = function (ctx) {
  if (!ctx.saveRoot) return null;
  // No "**": the Wine prefix links Z: to "/", which a recursive glob follows.
  var saves = Janus.glob(ctx.saveRoot +
    "/compatdata/pfx/drive_c/users/steamuser/AppData/Local" +
    "/EscapeTheBackrooms/Saved/SaveGames/MULTIPLAYER_*.sav");
  if (!saves.length) return null;
  return saves.length + (saves.length === 1 ? " saved game" : " saved games");
};

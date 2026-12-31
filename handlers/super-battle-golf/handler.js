// Super Battle Golf: Unity 6 (6000.3) Mono, native Linux. Mirror netcode.
//
// Online play goes through Epic Online Services, which wants a real Steam
// ticket (one account per machine), so Goldberg can't use it. The game also has
// a direct KCP transport it uses for "Play Offline"; Janus's plugin
// (payload/JanusSbg.dll, source in plugin/) keeps every instance offline,
// lets player 1 host over it and the others connect to 127.0.0.1, accepts
// them on the host, shares the profile names, skips the intro and message of
// the day, turns the Discord button off and holds the game at its tile size.
// Goldberg only gives each player their own Steam name, ID and cloud saves.
// Voice chat goes over Epic's P2P, so there is none (and everyone is in one
// room anyway); the plugin also keeps the game off the microphone.
// UI scale: Janus's own JanusUiScale plugin (a copy in payload/), which Janus
// deploys only for Proton by itself; being plain managed code it is listed as
// one of this handler's plugins.
Game.appid = 4069520;
Game.minimumJanusVersion = "1.0.6";
Game.name = "Super Battle Golf";
Game.maxPlayers = 8;
Game.isolation = "full";          // ~/.config/unity3d per profile (settings)
Game.borderless = false;
Game.steamInputFilter = false;
Game.goldberg = true;
Game.goldbergDisableLan = true;   // no Steam lobbies: the game connects directly
Game.bepinexPlugins = ["JanusSbg.dll", "JanusUiScale.dll"];

Janus.addOption("autoStart", {
  label: "Start the game and join automatically",
  description: "Player 1 hosts straight from the title screen and everyone " +
               "else joins. Off = player 1 presses the start button, then the " +
               "others press JOIN PLAYER 1.",
  type: "bool", default: true});
Janus.addOption("uiScale", {
  label: "UI scale",
  description: "Bigger menus and HUD. \"auto\" = as big as on a whole 1080p " +
               "screen (2x in half and quarter tiles); each menu is shrunk back " +
               "as far as needed to fit. 1.0 = off.",
  type: "choice", default: "auto",
  choices: ["auto", "1.0", "1.25", "1.5", "1.75", "2.0", "2.25", "2.5"]});
Janus.addOption("skipIntro", {
  label: "Skip the intro",
  description: "Go straight to the main menu.",
  type: "bool", default: true});
Janus.addOption("skipTutorial", {
  label: "Turn off tutorial hints",
  description: "Marks the tutorial objectives and hints as finished. Off by " +
               "default: a first game may want them.",
  type: "bool", default: false});
Janus.addOption("vsync", {
  label: "Keep the game's vsync",
  description: "Off (default): vsync is turned off for every player, as with " +
               "it on the second player's picture had graphical problems. On = " +
               "the game's own vsync and frame limit settings apply.",
  type: "bool", default: false});
Janus.addOption("fpsCap", {
  label: "Frame rate limit",
  description: "Most frames per second each player's game draws while vsync " +
               "is off, to spare the graphics card. A lower limit set in the " +
               "game's own settings still applies.",
  type: "choice", default: "60",
  choices: ["30", "60", "90", "120", "144", "240", "off"]});

Game.launchMessage = Janus.getOption("autoStart") === false
  ? "To play together: player 1 starts a game (the start button, then Start). " +
    "Everyone else then presses JOIN PLAYER 1."
  : "Player 1 hosts and everyone joins by themselves; give it half a minute. " +
    "Player 1 sets up and starts the match.";

// Same rule as Janus's "auto" UI scale: the size on a whole 1080p screen.
function uiScale(ctx) {
  const v = String(ctx.options.uiScale || "auto");
  if (v !== "auto") return parseFloat(v) || 1;
  if (!ctx.width || !ctx.height) return 1;
  const eff = Math.min(ctx.height, ctx.width * 9 / 16);
  return Math.max(1, Math.min(2.5, Math.round(1080 / eff * 4) / 4));
}

Game.play = function (ctx) {
  ctx.env.JANUS_SBG_ROLE = ctx.instance === 1 ? "host" : "join";
  ctx.env.JANUS_SBG_NAME = String(ctx.profile.name);
  ctx.env.JANUS_SBG_PORT = "27777";
  ctx.env.JANUS_SBG_VSYNC = ctx.options.vsync ? "1" : "0";
  ctx.env.JANUS_SBG_FPS = ctx.options.fpsCap === "off" ? "0" : String(ctx.options.fpsCap);
  ctx.env.JANUS_SBG_AUTOSTART = ctx.options.autoStart ? "1" : "0";
  ctx.env.JANUS_SBG_SKIPINTRO = ctx.options.skipIntro ? "1" : "0";
  ctx.env.JANUS_SBG_SKIPTUTORIAL = ctx.options.skipTutorial ? "1" : "0";
  ctx.env.JANUS_SBG_MUTE_MUSIC = ctx.instance > 1 ? "1" : "0";  // one soundtrack
  const scale = uiScale(ctx);
  if (scale > 1) {
    ctx.env.JANUS_UI_SCALE = String(scale);
    // Pieces that sit off screen by design must not shrink the whole HUD:
    // markers following players/objects, the customisation menu's VIP panel,
    // the main menu's slanted button backdrop.
    ctx.env.JANUS_UI_IGNORE = "Name tag(Clone),Worldspace icon(Clone),VIP,Buttons Bg";
  }
  if (ctx.width && ctx.height) {
    ctx.env.JANUS_SBG_SIZE = `${ctx.width}x${ctx.height}`;
    ctx.gameArgs.push("-screen-fullscreen", "0",
                      "-screen-width", String(ctx.width),
                      "-screen-height", String(ctx.height));
  }
};

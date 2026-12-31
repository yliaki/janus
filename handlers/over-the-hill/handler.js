// over the hill (Funselektor) — Unity 6 (6000.0) IL2CPP, native Linux build.
// Online-only co-op over Photon Fusion (a private/public room with a code);
// there is no LAN mode, so players need an internet connection. Photon takes
// anonymous players, so Goldberg instances (own Steam IDs and names) connect.
//
// - payload/janus_oth.so (source in payload/src) is LD_PRELOADed into each
//   game: UI scale (Janus's il2cpp uiscale), first-run screens, automatic
//   room hosting / joining by code over localhost, one soundtrack.
// - Getting together: player 1 only picks the region and area (A, A); the
//   others join by themselves. Until all are in, menus are covered and input
//   is off (except player 1 on those two pages). The room is private and,
//   once everyone is in, hidden from the server browser. Then A = spawn.
// - The game fills any tile (windowed at the tile size). Its UI scales with
//   the window height, so half-screen tiles need the UI scale (auto = 2x).
// - Saves: ~/.config/unity3d/Funselektor/over the hill/Steam/<steam id>/ in
//   each player's own home (isolation full).
// - The mod looks game classes up by name (GameStateManager,
//   OverlandNetworkRunner, ContextUICreateServer, ContextUIServerJoinByCode);
//   after a game update that renames them it logs that and stays out of the
//   way (janus_oth.log in the profile's home), the game still runs.
// - A join can time out while the games are loading (the game's own notice);
//   the mod dismisses it and tries again (seen: success by the third try).
//
// Validated 2026-12-30/31 with build 26.12.22_4754739: 2 instances, 1920x540
// stacked and 960x1080 side by side, fake pads on an invisible screen, to
// both cars in Emerald Lake; button spam on both pads during setup left
// nobody off course (stacked). Not tried: 3-4 players, real pads, the
// timeouts.
Game.appid = 2929250;
Game.minimumJanusVersion = "1.0.6";
Game.name = "over the hill";
Game.maxPlayers = 4;
Game.isolation = "full";
Game.borderless = false;
Game.steamInputFilter = false;
Game.goldberg = true;
Game.exeName = "over the hill.x86_64";
Game.mirrorCopyInstead = ["over the hill.x86_64"];
Game.mirrorExclude = ["unity.lock"];

Janus.addOption("autoConnect", {
  label: "Play together automatically",
  description: "Player 1 picks the region and area of a private online room " +
               "and everyone else joins it by itself. The menus are covered " +
               "until all are in. Off: use the game's Multiplayer menu yourselves.",
  type: "bool", default: true});
Janus.addOption("uiScale", {
  label: "UI scale",
  description: "Bigger menus and HUD. \"auto\" gives each tile the size the " +
               "UI has on a whole 1080p screen (2x in half and quarter tiles).",
  type: "choice", choices: ["auto", "1", "1.25", "1.5", "1.75", "2"],
  default: "auto"});
Janus.addOption("music", {
  label: "Music from",
  description: "\"first\" plays the music in player 1's window only (one " +
               "soundtrack); \"all\" in every window.",
  type: "choice", choices: ["first", "all"], default: "first"});
Janus.addOption("importSave", {
  label: "Copy my progress into",
  description: "Copy your real over the hill profiles (unlocked areas, " +
               "cars) into a player's profile the first time it plays: " +
               "\"all\" = every player, \"first\" = only the Steam account's. " +
               "A copy: your real saves are never written. \"none\" = fresh.",
  type: "choice", choices: ["all", "first", "none"], default: "none"});

Game.launchMessage = Janus.getOption("autoConnect")
  ? "Needs internet. Player 1: pick a region and area when they appear; " +
    "the others join by themselves. Then everyone presses A to spawn."
  : "Needs internet. Player 1: Multiplayer, Create. The others: " +
    "Multiplayer, Join by Code, with the code shown in player 1's lobby.";

const DATA = ".config/unity3d/Funselektor/over the hill";
const PORT = "47929";

function seedSave(ctx) {
  const mode = ctx.options.importSave;
  if (!(mode === "all" || (mode === "first" && ctx.profile.owner))) return;
  const dst = `${ctx.home}/${DATA}/Steam/${ctx.profile.steamId}/Saves`;
  if (Janus.exists(dst)) return;
  // The real account's folder (the newest, if Steam has had several).
  const real = Janus.glob(`~/${DATA}/Steam/*/Saves`)
    .filter(p => !p.startsWith(ctx.home + "/"));
  if (!real.length) return;
  const src = real.find(p => p.includes(`/Steam/${ctx.profile.steamId}/`)) || real[0];
  Janus.copy(src, dst);
  Janus.log(`copied ${src} -> ${dst}`);
}

Game.profileInfo = function (ctx) {
  const files = Janus.glob(`${ctx.saveRoot}/home/${DATA}/Steam/*/Saves/*.json`);
  const saves = [];
  for (const f of files) {
    if (f.endsWith("/ProfileMetadata.json")) continue;
    let head = null;
    try { head = Janus.readJson(f).Header; } catch (e) { continue; }
    if (head) saves.push(`${head.Name} ${Math.round((head.WorldCompletionRate || 0) * 100)}%`);
  }
  return saves.length ? `Saves: ${saves.join(", ")}`.slice(0, 60) : null;
};

Game.buildCommand = function (ctx) {
  return [`${ctx.gameDir}/over the hill.x86_64`];
};

Game.onMirrorReady = function (ctx) {
  Janus.copy(Janus.payloadPath("janus_oth.so"), `${ctx.gameDir}/janus_oth.so`);
};

Game.buildEnvironment = function (ctx, env) {
  // $ORIGIN = the folder of the program being started: only the game's mirror
  // has the library (gamescope and bwrap just skip it with a notice).
  env.LD_PRELOAD = env.LD_PRELOAD
    ? `${env.LD_PRELOAD}:$ORIGIN/janus_oth.so` : "$ORIGIN/janus_oth.so";
};

Game.play = function (ctx) {
  seedSave(ctx);
  const host = ctx.players.find(p => p.instance === 1);
  const scale = ctx.options.uiScale;
  ctx.env.SteamAppId = String(ctx.appid);
  ctx.env.JANUS_OTH_LOG = `${ctx.home}/janus_oth.log`;
  ctx.env.JANUS_OTH_AUTO = ctx.options.autoConnect && ctx.players.length > 1 ? "1" : "0";
  ctx.env.JANUS_OTH_ROLE = ctx.instance === 1 ? "host" : "join";
  ctx.env.JANUS_OTH_PORT = PORT;
  ctx.env.JANUS_OTH_INSTANCE = String(ctx.instance);
  ctx.env.JANUS_OTH_PLAYERS = String(ctx.players.length);
  ctx.env.JANUS_OTH_ID = String((host || ctx).profile.steamId);
  ctx.env.JANUS_OTH_MUSIC = ctx.instance === 1 || ctx.options.music === "all" ? "1" : "0";
  ctx.env.JANUS_UI_LOG = `${ctx.home}/janus_uiscale.log`;
  if (ctx.verbose) ctx.env.JANUS_UI_VERBOSE = "1";
  if (scale === "auto") {
    ctx.env.JANUS_UI_AUTO = "1";
    ctx.env.JANUS_UI_SCALE = "2";
  } else {
    ctx.env.JANUS_UI_SCALE = scale;
  }
  if (ctx.width && ctx.height)
    ctx.gameArgs.push("-screen-fullscreen", "0",
                      "-screen-width", String(ctx.width),
                      "-screen-height", String(ctx.height));
};

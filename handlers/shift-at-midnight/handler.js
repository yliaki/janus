// Shift At Midnight — Unity 6000.0 (IL2CPP), Proton (Windows-only build).
// Online co-op (Steam lobby + Photon Fusion through Photon's cloud, so the
// PC needs internet). Every player is a separate copy of the game.
//
// What the handler and its BepInEx plugin (plugin/) do:
//  - each tile's pad works although only one window has the desktop's focus:
//    Unity's Input System is told to ignore focus, and each game's PlayerInput
//    is switched to the pad (an unfocused game otherwise stays on keyboard);
//  - the publisher's EULA is accepted if the game shows it (it never did in
//    testing, so that part is untested);
//  - the frame rate is capped (option fpsCap) and the on-screen keyboard is on
//    for Big Picture / GUI sessions;
//  - the first-run language list and story are skipped (the pet is named after
//    the player); the game's voice chat doesn't transmit;
//  - player 1's lobby invites the others (Janus's Steam emulator accepts by
//    itself) and they press Ready themselves;
//  - menus and HUD are enlarged in small tiles (plugin/UiFit.cs; Janus's own
//    Game.uiScale can't hook this Unity 6 build);
//  - Game.staggerSeconds: see below.
// Player 1: Play > Host Lobby > save > Story Mode > Start Lobby, then Ready
// and Start Game. The others press nothing until the night starts.
//
// Tested with 2 players, both 1920x540 and 960x1080 tiles, fake XInput pads:
// menus, auto-join, auto-ready, game start, each pad moving only its own
// player, the frame cap; in the night the plugin costs no frame time worth
// measuring. Not tested: 3-4 players, a whole night, saving and continuing, the
// on-screen keyboard.
Game.appid = 3722330;
Game.minimumJanusVersion = "1.0.6";
Game.name = "Shift At Midnight";
Game.maxPlayers = 4;
Game.exeName = "ShiftAtMidnight.exe";
Game.isolation = "full";
Game.borderless = false;
Game.steamInputFilter = false;
Game.goldberg = true;              // Steam lobbies through the emulator
Game.goldbergDisableLan = false;   // instances see each other as friends
Game.goldbergInvites = true;
// Smart prefixes link windows/ and "Program Files (x86)" into the game's own
// prefix, so two Protons setting up at once can crash on each other (os.remove
// FileNotFoundError): give each one time.
Game.staggerSeconds = 12;

const BEPINEX = {
  url: "https://thunderstore.io/package/download/BepInEx/BepInExPack_IL2CPP/6.0.755/",
  sha256: "a3ec977c7760c6045b742a9bf3e59c7b11baa80b023f402ebdbff07bad6b0d96",
  label: "BepInExPack IL2CPP 6.0.755",
  dir: "BepInExPack_IL2CPP-6.0.755",
};
const INTEROP_WIN = "C:\\janus-bepinex-interop";

const modsDir = ctx => ctx.profilesDir.replace(/\/profiles\/?$/, "") + `/mods/${ctx.appid}`;

function uiFactor(ctx) {
  if (ctx.options.uiScale !== "auto") return parseFloat(ctx.options.uiScale) || 1;
  if (!ctx.width || !ctx.height) return 1;
  const h = Math.min(ctx.height, ctx.width * 9 / 16);
  // in a tall tile the menu's wide title leaves the screen beyond 1.5
  const max = ctx.width < ctx.height ? 1.5 : 2.5;
  return Math.max(1, Math.min(max, Math.round(1080 / h * 4) / 4));
}
const UI_SCALES = ["auto"];
for (let i = 10; i <= 25; i++) UI_SCALES.push((i / 10).toFixed(1));
Janus.addOption("uiScale", {
  label: "UI scale",
  description: "Make menus and HUD bigger in small screens. \"auto\" = as big " +
               "as on a whole 1080p screen. 1.0 = the game's own size.",
  type: "choice", choices: UI_SCALES, default: "auto"});

Janus.addOption("autoJoin", {
  label: "Pull players into the host's lobby",
  description: "When player 1 creates a lobby, the others join it by " +
               "themselves. Off = use the lobby's invite button.",
  type: "bool", default: true});
Janus.addOption("autoReady", {
  label: "Ready up the joining players",
  description: "Players 2-4 press Ready by themselves in the lobby.",
  type: "bool", default: true});
Janus.addOption("voiceChat", {
  label: "In-game voice chat",
  description: "Off: the games don't send your microphone (everyone is in " +
               "the same room, and it would echo).",
  type: "bool", default: false});
Janus.addOption("skipIntro", {
  label: "Skip the intro story",
  description: "A new player's story and pet screens are answered " +
               "automatically (the first pet, named after the player). Off = " +
               "play them and choose.",
  type: "bool", default: true});
Janus.addOption("fpsCap", {
  label: "Frame rate cap",
  description: "The game runs uncapped by itself. Janus's own frame limit " +
               "still applies, so more than that setting has no effect. " +
               "\"game\" = leave the game's settings alone.",
  type: "choice", choices: ["30", "40", "45", "60", "72", "90", "120", "144", "game"],
  default: "60"});
Game.oskEnabled = true;            // lobby names and passwords
Game.hostPlayer = 1;
Game.hostNote = "Creates the lobby; the save is kept in this profile";
Game.launchMessage = "Player 1: Play > Host Lobby > pick a save > Start Lobby. " +
  "The others join and ready up by themselves; then player 1 presses Ready and " +
  "Start Game. 4 players: set Max Players to 4 first.";

Game.profileInfo = function (ctx) {
  const reg = `${ctx.saveRoot}/compatdata/pfx/user.reg`;
  if (ctx.saves !== "own" || !Janus.exists(reg)) return null;
  // PlayerPrefs keys of save slot N start with the digit N
  const slots = Janus.readFile(reg).match(/^"[0-2]EventQueued0_h/gm);
  const n = slots ? slots.length : 0;
  return n ? `${n} of 3 save slots used` : "No saves yet";
};

Game.onMirrorReady = function (ctx) {
  const dir = modsDir(ctx), g = ctx.gameDir, m = BEPINEX;
  if (!Janus.exists(`${dir}/${m.dir}/.complete`)) {
    if (Janus.exists(`${dir}/${m.dir}`)) Janus.remove(`${dir}/${m.dir}`);
    const zip = Janus.download(m.url, `${dir}/${m.dir}.zip`, {sha256: m.sha256, label: m.label});
    Janus.extract(zip, `${dir}/${m.dir}`);
    Janus.remove(zip);
    Janus.writeFile(`${dir}/${m.dir}/.complete`, m.url + "\n");
  }
  for (const f of Janus.glob(`${dir}/${m.dir}/BepInExPack/*`))
    Janus.copy(f, `${g}/${f.split("/").pop()}`);
  Janus.copy(`${dir}/${m.dir}/BepInExPack/.doorstop_version`, `${g}/.doorstop_version`);
  Janus.mkdir(`${g}/BepInEx/plugins`);
  Janus.deployPayload(`${g}/BepInEx/plugins/Janus`);
};

// BepInEx turns the game's IL2CPP code into "interop" assemblies on a
// prefix's first launch (about a minute and several GB of RAM). Copy another
// player's; BepInEx regenerates them by itself after a game update.
function shareInterop(ctx) {
  const mine = `${ctx.winePrefix}/drive_c/janus-bepinex-interop`;
  Janus.mkdir(mine);
  if (Janus.exists(`${mine}/interop/assembly-hash.txt`)) return;
  const other = Janus.glob(`${ctx.profilesDir}/*/${ctx.appid}/compatdata/pfx/` +
                           "drive_c/janus-bepinex-interop/interop/assembly-hash.txt")[0];
  if (!other) return;
  const src = other.replace(/\/interop\/assembly-hash\.txt$/, "");
  for (const d of ["interop", "unity-libs"])
    if (Janus.exists(`${src}/${d}`)) Janus.copy(`${src}/${d}`, `${mine}/${d}`);
}

Game.play = function (ctx) {
  if (!ctx.winePrefix) Janus.error("Shift At Midnight: no Wine prefix (expected a Proton launch).");
  shareInterop(ctx);
  const log = ctx.verbose ? "true" : "false";
  Janus.writeFile(`${ctx.gameDir}/BepInEx/config/BepInEx.cfg`,
    `[IL2CPP]\n\nIL2CPPInteropAssembliesPath = ${INTEROP_WIN}\n\n` +
    `[Logging.Console]\n\nEnabled = false\n\n[Logging.Disk]\n\nEnabled = ${log}\n`);
  const dlls = ctx.env.WINEDLLOVERRIDES;
  ctx.env.WINEDLLOVERRIDES = (dlls ? dlls + ";" : "") + "winhttp=n,b";
  ctx.env.JANUS_SHIFT_ROLE = ctx.instance === 1 ? "host" : "join";
  ctx.env.JANUS_SHIFT_AUTOJOIN = ctx.options.autoJoin ? "1" : "0";
  ctx.env.JANUS_SHIFT_READY = ctx.options.autoReady ? "1" : "0";
  ctx.env.JANUS_SHIFT_VOICE = ctx.options.voiceChat ? "1" : "0";
  ctx.env.JANUS_SHIFT_SKIPINTRO = ctx.options.skipIntro ? "1" : "0";
  ctx.env.JANUS_SHIFT_PETNAME = ctx.profile.name.split(" ")[0];
  ctx.env.JANUS_UI_SCALE = String(uiFactor(ctx));
  ctx.env.JANUS_SHIFT_FPS = String(parseInt(ctx.options.fpsCap, 10) || 0);
  if (ctx.verbose) ctx.env.JANUS_SHIFT_DUMP = "1";
  if (ctx.width && ctx.height) {
    ctx.env.JANUS_SHIFT_SIZE = `${ctx.width}x${ctx.height}`;
    ctx.gameArgs.push("-screen-fullscreen", "0", "-popupwindow",
                      "-screen-width", String(ctx.width),
                      "-screen-height", String(ctx.height));
  }
};

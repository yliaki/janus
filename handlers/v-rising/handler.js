// V Rising — Unity 2022.3 (IL2CPP), Windows build, Proton. Co-op in one world on one
// PC, without online accounts and without a server browser.
//
// How the players meet: "Private Game" makes player 1's game start the server that
// comes with the game (VRising_Server/), and the others join it at 127.0.0.1. That
// part needs neither Steam nor Epic online: Goldberg gives every player a Steam
// identity, which the server accepts, and only the Epic login fails (the game would
// retry it for ever). payload/JanusVRising.dll (plugin/, a BepInEx 6 plugin of ours)
// does the rest by itself:
//   - player 1's newest world continues 4 s after the main menu appears (B: the
//     menu); without a world the "Private Game" page opens;
//   - the others wait at the main menu and join when that world has loaded (two games
//     loading at once need several GB more). Who leaves gets "X: join" there;
//   - everyone lands in player 1's clan: the game's own P2PClanAutoJoinSystem, which
//     this build has switched off;
//   - new characters are offered the profile's name; the start-up video is skipped;
//   - the window follows its tile (Game.resizeGame), and the clan's health bars stay
//     clear of the player's own in low windows.
//
// The tutorial: a new vampire wakes in a crypt, goes through a graveyard and picks where
// to enter the world (about 6 minutes, measured 2026-12-18). The world holds a row of
// copies of crypt and graveyard and the server spreads new vampires over them, so the
// plugin moves the others into player 1's copy ("together", on) or everybody straight to
// the two exits with the materials found on the way ("skipTutorial", off). The exits are
// still the game's own, and its quests go on outside: "Find a way out from the Graveyard"
// counts, and the spell slots can be earned there. The moves are admin events: writeAdmins()
// puts the session's players on the server's admin list, the plugin logs in as admin for
// the move and out again.
//
// UI: payload/janus_uiscale.dll (src/il2cpp_uiscale), loaded by the plugin, plus the
// game's own "Font Scaling". V Rising sizes its UI by the window's height alone, hence
// JANUS_UI_BY_HEIGHT for tall and quarter tiles.
//
// BepInEx isn't shipped: the first launch downloads the pinned pack (sha256-checked)
// into ~/.local/share/janus/mods/1604030/, never into the Steam install. See
// shareInterop() for the preparation it does once per game version.
//
// Saves: the world is in player 1's profile (CloudSaves/<Steam ID>/v4/<world>/), the
// characters are in the world, by each profile's Steam ID. Player 1's "Save & Exit"
// saves; stopping the session kills the server, so it also autosaves every minute.
//
// Memory: about 5 GB per game at the default graphics plus 2.7 GB for the server. On
// 11 GB with integrated graphics two players needed low graphics and 14-16 GB of swap.
//
// Validated 2026-12-18 on 1.1.13.0 (fake pads, steam-split): first start with download,
// new world, Continue, joining, leaving and rejoining, clan (also for someone who joins
// later), each pad driving only its own game; menus and HUD at 1920x600, 1920x540,
// 960x1080, 960x540 and 1920x1080, also re-sized while playing.
// Also: the tutorial together, skipping it, and entering the world at the same place.
// From Big Picture too: first start, joining, stopping while player 2 waits.
// Not tried: more than two players at once, real pads, the desktop GUI.
Game.appid = 1604030;
Game.minimumJanusVersion = "1.0.3";
Game.name = "V Rising";
Game.maxPlayers = 4;
Game.exeName = "VRising.exe";
Game.isolation = "full";
Game.borderless = false;
Game.steamInputFilter = false;
Game.goldberg = true;              // a Steam identity per player, and the mirror
Game.goldbergDisableLan = true;    // JanusVRising.dll connects them by itself
Game.oskEnabled = true;            // world, character and chest names
Game.resizeGame = "file";          // JanusVRising.dll follows $JANUS_SIZE_FILE
Game.hostPlayer = 1;
Game.hostNote = "The world is saved in this profile";

Janus.addOption("coop", {
  label: "Play in one world",
  description: "Player 1's game opens its world and the others join it by themselves. " +
               "Off = every player gets the plain main menu.",
  type: "bool", default: true});
Janus.addOption("autoContinue", {
  label: "Continue the last world by itself",
  description: "Player 1's newest world starts a few seconds after the main menu " +
               "appears (B stops it, to choose another). Off = player 1 picks in the menu.",
  type: "bool", default: true});
Janus.addOption("clan", {
  label: "Put everyone in one clan",
  description: "Player 1 starts a clan and the others join it by themselves: shared castle, no " +
               "hurting each other, everyone on the map. Off = make clans in the game.",
  type: "bool", default: true});
Janus.addOption("together", {
  label: "Start the tutorial together",
  description: "New vampires each wake in their own copy of the game's first area (about six " +
               "minutes). On = the others are brought into player 1's and play it together.",
  type: "bool", default: true});
Janus.addOption("skipTutorial", {
  label: "Skip the tutorial area",
  description: "New vampires go straight to its exits and get the materials lying on the way. " +
               "Off by default: it teaches the controls.",
  type: "bool", default: false});
const UI_SCALES = ["auto", "1.0", "1.25", "1.5", "1.75", "2.0", "2.5"];
Janus.addOption("uiScale", {
  label: "UI scale",
  description: "Make menus and HUD bigger in small screens (the most each one grows; it " +
               "stays on screen). \"auto\" = as big as on a whole 1080p screen. " +
               "1.0 = the game's own size.",
  type: "choice", choices: UI_SCALES, default: "auto"});
Janus.addOption("fontScale", {
  label: "Text size",
  description: "The game's own \"Font Scaling\" option. \"auto\" = bigger text in a split " +
               "screen. \"keep\" = what each player set in the game's options.",
  type: "choice", choices: ["auto", "keep", "1.0", "1.25", "1.5"], default: "auto"});
Janus.addOption("graphics", {
  label: "Graphics",
  description: "\"auto\" = low when this PC's memory is short for this many players, else what " +
               "each player set in the game. \"low\"/\"medium\" = always that (it replaces the " +
               "player's own graphics settings). " +
               "\"keep\" = the game's own settings.",
  type: "choice", choices: ["auto", "low", "medium", "keep"], default: "auto"});
Janus.addOption("tutorials", {
  label: "Tutorial hints",
  description: "The game's hints for new players. Off = no hint pop-ups.",
  type: "bool", default: true});

const COOP = Janus.getOption("coop");
const FIRST = !Janus.exists("~/.local/share/janus/mods/1604030");
const TUTORIAL = Janus.getOption("skipTutorial")
  ? "New vampires skip the tutorial: take a few steps, then press A at the door and at the gate. "
  : Janus.getOption("together")
    ? "New vampires play the tutorial together first (about six minutes). You can skip it: turn " +
      "on \"Skip the tutorial area\" in this game's Janus options. "
    : "New vampires play the tutorial alone first (about six minutes). You can skip it in this " +
      "game's Janus options. ";
Game.launchMessage =
  (FIRST ? "First start: Janus downloads a mod loader (33 MB) and prepares the game. The " +
           "screens stay black for two or three minutes.\n\n" : "") +
  (COOP ? "Player 1 hosts: the last world continues by itself. Without one, pick a " +
          "difficulty and Start New Game. The others join by themselves.\n\n" + TUTORIAL +
          "When the map asks where to start, all pick the same place.\n\n" +
          "To stop, player 1 chooses System -> Save & Exit." : "");

const BEPINEX = {
  url: "https://thunderstore.io/package/download/BepInEx/BepInExPack_V_Rising/1.733.2/",
  sha256: "eabfb53d80bed427ddbd1ecf8af4dcd6e82e152809d44ab3218d0a09984f491c",
  label: "BepInExPack V Rising 1.733.2",
  dir: "BepInExPack_V_Rising-1.733.2",
};
const LINK_PORT = 27941;            // loopback: JanusVRising.dll tells the others where to join
const modsDir = ctx => ctx.profilesDir.replace(/\/profiles\/?$/, "") + `/mods/${ctx.appid}`;

function fetchBepInEx(ctx) {
  const dir = `${modsDir(ctx)}/${BEPINEX.dir}`;
  if (Janus.exists(`${dir}/.complete`)) return dir;
  if (Janus.exists(dir)) Janus.remove(dir);
  const zip = Janus.download(BEPINEX.url, `${dir}.zip`, {sha256: BEPINEX.sha256, label: BEPINEX.label});
  Janus.extract(zip, dir);
  Janus.remove(zip);
  Janus.writeFile(`${dir}/.complete`, BEPINEX.url + "\n");
  return dir;
}

// --- BepInEx's interop assemblies ------------------------------------------
// BepInEx turns the game's IL2CPP code into assemblies on its first run: about a
// minute, 5 GB of memory and 185 MB on disk. So only one game per game version does
// it, the others wait for it, and every profile gets hard links to the result.
const INTEROP = "janus-bepinex-interop";
const pfxInterop = pfx => `${pfx}/drive_c/${INTEROP}`;
const interopDone = dir => Janus.exists(`${dir}/interop/assembly-hash.txt`);

function gameKey(ctx) {
  const v = Janus.readFile(`${ctx.installDir}/VERSION`);
  return (/v[\w.-]+/.exec(v) || ["unknown"])[0] + "-" + BEPINEX.dir.split("-").pop();
}

function linkTree(src, dst) {
  const tmp = `${dst}.tmp`;
  for (const d of [tmp, dst]) if (Janus.exists(d)) Janus.remove(d, {force: true});
  Janus.mkdir(dst.replace(/\/[^/]+$/, ""));
  if (Janus.run(["cp", "-al", src, tmp], {timeout: 120}).code !== 0) {
    if (Janus.exists(tmp)) Janus.remove(tmp, {force: true});
    Janus.copy(src, tmp);
  }
  Janus.move(tmp, dst);
}

let hostPid = "";
Game.onInstanceStarted = function (ctx) {
  if (ctx.instance === 1) hostPid = String(ctx.pid || "");
};

function shareInterop(ctx) {
  const key = gameKey(ctx), cache = `${modsDir(ctx)}/interop-${key}`;
  const mine = pfxInterop(ctx.winePrefix), mark = `${mine}/janus-key.txt`;
  const has = dir => interopDone(dir) && Janus.exists(`${dir}/janus-key.txt`) &&
                     Janus.readFile(`${dir}/janus-key.txt`).trim() === key;
  if (has(mine)) {
    if (!interopDone(cache)) linkTree(mine, cache);
    return;
  }
  if (!interopDone(cache) && ctx.instance > 1 && ctx.players.length > 1) {
    const host = (ctx.players.find(p => p.instance === 1) || ctx.players[0]).profile.id;
    const theirs = pfxInterop(`${ctx.profilesDir}/${host}/${ctx.appid}/compatdata/pfx`);
    Janus.progress("Preparing V Rising for the first time (a minute or two)...");
    // Until they are there, player 1's game is gone, or five minutes.
    Janus.run(["sh", "-c", 'i=0; while [ ! -e "$1" ] && [ $i -lt 300 ]; do ' +
               'if [ -n "$2" ]; then s=$(cut -d" " -f3 /proc/$2/stat 2>/dev/null); ' +
               '[ -n "$s" ] && [ "$s" != Z ] || exit; fi; sleep 1; i=$((i+1)); done; sleep 2',
               "sh", `${theirs}/interop/assembly-hash.txt`, hostPid], {timeout: 330});
    if (has(theirs)) linkTree(theirs, cache);
  }
  if (interopDone(cache)) { linkTree(cache, mine); return; }
  if (Janus.exists(mine)) Janus.remove(mine, {force: true});
  Janus.mkdir(mine);
  Janus.writeFile(mark, key + "\n");          // this game makes them now
}

Game.onMirrorReady = function (ctx) {
  if (!ctx.winePrefix) Janus.error("V Rising: no Wine prefix (expected a Proton launch).");
  const pack = `${fetchBepInEx(ctx)}/BepInExPack_V_Rising`, g = ctx.gameDir;
  for (const f of Janus.glob(`${pack}/*`)) Janus.copy(f, `${g}/${f.split("/").pop()}`);
  Janus.copy(`${pack}/.doorstop_version`, `${g}/.doorstop_version`);
  const cfg = `${g}/BepInEx/config/BepInEx.cfg`;
  Janus.iniSet(cfg, "IL2CPP", "IL2CPPInteropAssembliesPath", `C:\\${INTEROP}`);
  // BepInEx's logs cost main-thread time (the pack even opens a console): only with -v.
  // Not UnityLogListening = false: the game then quits at once (2026-12-18).
  const log = ctx.verbose ? "true" : "false";
  Janus.iniSet(cfg, "Logging.Console", "Enabled", "false");
  Janus.iniSet(cfg, "Logging.Disk", "Enabled", log);
  Janus.mkdir(`${g}/BepInEx/plugins/Janus`);
  for (const f of ["JanusVRising.dll", "janus_uiscale.dll"])
    Janus.copy(Janus.payloadPath(f), `${g}/BepInEx/plugins/Janus/${f}`);
  serverSettings(ctx);
};

// Defaults of the server the host's game starts, in the mirror only.
// Janus stops a session by killing the games, so the server never gets to save on
// exit: at most a minute of play is lost instead of two.
function serverSettings(ctx) {
  const f = `${ctx.gameDir}/VRising_Server/VRisingServer_Data/StreamingAssets/Settings/ServerHostSettings.json`;
  const s = JSON.parse(Janus.readFile(f).replace(/^\uFEFF/, ""));
  s.AutoSaveInterval = 60;
  Janus.writeFile(f, JSON.stringify(s, null, 2));
}

// --- settings ---------------------------------------------------------------
const dataDir = pfx =>
  `${pfx}/drive_c/users/steamuser/AppData/LocalLow/Stunlock Studios/VRising`;

function uiFactor(ctx) {
  if (ctx.options.uiScale !== "auto") return parseFloat(ctx.options.uiScale) || 1;
  if (!ctx.width || !ctx.height) return 1;
  const h = Math.min(ctx.height, ctx.width * 9 / 16);    // the 16:9 area
  return Math.max(1, Math.min(2.5, Math.round(1080 / h * 4) / 4));
}

function memoryGb() {
  const m = /MemTotal:\s+(\d+)/.exec(Janus.readFile("/proc/meminfo"));
  return m ? Number(m[1]) / 1048576 : 64;
}

function graphicsArg(ctx) {
  const o = ctx.options.graphics;
  if (o === "low" || o === "medium") return `-${o}Graphics`;
  // A client takes about 5 GB at the game's defaults, the server 2.7.
  if (o === "auto" && memoryGb() < 8 + 5 * (ctx.numPlayers || 1)) return "-lowGraphics";
  return null;
}

function writeSettings(ctx) {
  const f = `${dataDir(ctx.winePrefix)}/Settings/v4/ClientSettings.json`;
  let s = {};
  if (Janus.exists(f)) { try { s = Janus.readJson(f); } catch (e) { s = {}; } }
  const sec = k => (s[k] = s[k] || {});
  // Start-up screens: brightness, the licence, region and date of birth. Nobody's
  // age is made up: a player who hasn't answered counts as too young for chat and
  // voice, all the date is for.
  const g = sec("General");
  g.HasCompletedFirstStartupV4 = true;
  g.HasCompletedInitialBrightnessCalibration = true;
  if (!g.AgeGateUnlockDate) g.AgeGateUnlockDate = {Year: 2999, Month: 1, Day: 1};
  Object.assign(sec("GameClient"), {HasSeenCinematic: true, AnalyticsEnabled: false});
  const ui = sec("Interface");
  ui.DisableChat = true;
  ui.TutorialsEnabled = ctx.options.tutorials;
  if (ctx.options.fontScale !== "keep")
    ui.FontScaling = ctx.options.fontScale === "auto"
      ? (uiFactor(ctx) > 1 ? 1.5 : 1.0) : parseFloat(ctx.options.fontScale);
  const snd = sec("Sound");
  snd.SoundInBackground = true;
  snd.VOIPAutojoin = false;
  snd.DisableMusic = ctx.instance > 1;        // one soundtrack
  const gfx = sec("GraphicSettings");
  if (ctx.width && ctx.height) gfx.Resolution = {x: ctx.width, y: ctx.height};
  gfx.WindowMode = 3;
  Janus.writeJson(f, s);
}

// The worlds a profile hosts.
Game.profileInfo = function (ctx) {
  const worlds = Janus.glob(`${dataDir(ctx.saveRoot + "/compatdata/pfx")}/CloudSaves/*/v4/*/ServerHostSettings.json`)
    .map(f => { try { return Janus.readJson(f).Name; } catch (e) { return null; } })
    .filter(n => n);
  if (!worlds.length) return null;
  return `${worlds.length} world${worlds.length > 1 ? "s" : ""}: ${worlds.slice(0, 2).join(", ")}`.slice(0, 60);
};

// The players of this session are admins of the server player 1's game starts: the
// mod needs it for a moment in the starting area (StartArea in JanusVRising.cs).
function writeAdmins(ctx) {
  const dir = `${dataDir(ctx.winePrefix)}/Settings`, f = `${dir}/adminlist.txt`, ours = `${dir}/adminlist-janus.txt`;
  const read = p => Janus.exists(p) ? Janus.readLines(p).map(l => l.trim()).filter(l => l) : [];
  const before = read(ours), own = read(f).filter(l => !before.includes(l));
  const ids = COOP && (ctx.options.together || ctx.options.skipTutorial)
    ? ctx.players.map(p => String(p.profile.steamId)).filter(i => !own.includes(i)) : [];
  Janus.writeFile(ours, ids.map(i => i + "\n").join(""));
  Janus.writeFile(f, own.concat(ids).map(i => i + "\n").join(""));
}

// Names the game takes: letters and digits, up to 20.
const charName = name => name.normalize("NFD").replace(/[^A-Za-z0-9]/g, "").slice(0, 20);

Game.play = function (ctx) {
  shareInterop(ctx);
  writeSettings(ctx);
  if (ctx.instance === 1) writeAdmins(ctx);
  const dlls = ctx.env.WINEDLLOVERRIDES;
  ctx.env.WINEDLLOVERRIDES = (dlls ? dlls + ";" : "") + "winhttp=n,b";
  ctx.env.ENABLE_GAMESCOPE_WSI = "0";   // as Megabonk: Unity can freeze through that layer
  ctx.env.JANUS_UI_SCALE = String(uiFactor(ctx));
  ctx.env.JANUS_UI_BY_HEIGHT = "1";
  if (ctx.options.uiScale === "auto") ctx.env.JANUS_UI_AUTO = "1";   // also when tiles re-flow
  if (ctx.verbose) ctx.env.JANUS_UI_VERBOSE = "1";
  if (COOP) {
    const host = ctx.players.find(p => p.instance === 1);
    ctx.env.JANUS_VR_ROLE = ctx.instance === 1 ? "host" : "join";
    ctx.env.JANUS_VR_PORT = String(LINK_PORT);
    ctx.env.JANUS_VR_CLAN = ctx.options.clan ? "1" : "0";
    ctx.env.JANUS_VR_TOGETHER = ctx.options.together ? "1" : "0";
    ctx.env.JANUS_VR_SKIP = ctx.options.skipTutorial ? "1" : "0";
    ctx.env.JANUS_VR_CONTINUE = ctx.options.autoContinue ? "1" : "0";
    ctx.env.JANUS_VR_HOSTNAME = host ? host.profile.name : "Player 1";
  }
  ctx.env.JANUS_VR_NAME = charName(ctx.profile.name);
  const gfx = graphicsArg(ctx);
  if (gfx) ctx.gameArgs.push(gfx);
  if (ctx.width && ctx.height)
    ctx.gameArgs.push("-screen-fullscreen", "0", "-popupwindow",
                      "-screen-width", String(ctx.width), "-screen-height", String(ctx.height));
};

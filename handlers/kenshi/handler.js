// Kenshi — Ogre 2 engine, Windows build, Proton. The game is single player;
// co-op comes from KenshiCoop (github.com/nhoral/KenshiCoop, AGPL-3.0,
// experimental, two players), a plugin for RE_Kenshi (github.com/
// BFrizzleFoShizzle/RE_Kenshi, GPL-3.0). Neither is on the Steam Workshop.
// Janus doesn't ship them: the first launch downloads the pinned releases
// below from GitHub (sha256-checked) into ~/.local/share/janus/mods/233860/
// and puts them into each player's mirror, never into the Steam install.
//
// Versions: Steam has Kenshi 1.0.68, RE_Kenshi and KenshiCoop run on 1.0.65.
// RE_Kenshi's installer makes a 1.0.65 exe from the 1.0.68 one with the patch
// in its zip (courgette64.exe -apply); ensureExe() does the same, once, under
// Proton's Wine, and checks the result's MD5 against RE_Kenshi's own list.
//
// Joining needs no Steam IDs and no F2 panel: KenshiCoop takes its settings
// from KENSHICOOP_* variables (src/plugin/core/Config.cpp, v0.51). Player 1
// hosts over UDP on 127.0.0.1 and the other retries every 2 s, so the order
// they start in doesn't matter. When the host's world is up the mod streams it
// to the other game, which loads it from its main menu.
//
// Input: Kenshi is keyboard and mouse only, so every pad drives a keyboard and
// mouse inside its own gamescope (Game.keyboardMouse). Kenshi's mouse-only
// launcher dialog is confirmed by payload/press_ok.py.
//
// Validated 2026-12-18 (2 x 960x1200): first start with download and patch; new
// "Multiplayer (Wanderer x2)" world and Continue, a player 2 without saves pulled
// in both times; each player's moves seen by the other; saves and settings per
// profile; the downloads' failures (offline, stalled, killed, corrupt, disk full).
//
// Window and interface: payload/JanusKenshi.dll (source and build: plugin/), an
// Ogre plugin listed in Plugins_x64.cfg. Wine ignores resizing the game from
// outside and Kenshi's launcher squares tall windows and refuses low ones, so it
// sets the window to the tile's size from inside and follows every re-flow
// (Game.resizeGame). It also writes data/gui/layout/ (in the mirror) for that
// size, windows as big as on a whole 1080p screen and side by side a HUD in two
// rows, answers Kenshi's question for its UI scale, and keeps windows on screen.
// Checked 2026-12-18: menus and HUD at 960x1200, 960x1080, 1920x600, 960x540 and
// 1920x1200 (after player 2 left); inventory, stats, building, the map window's
// tabs, conversations, pause menu and options at 960x1080 or 960x1200 and
// 960x540, options also at 1920x600. Not seen in use: trading.
// Log: janus_kenshi.log in the mirror; JANUS_UI_DUMP=1 lists the widgets.
// Text doesn't change size in a re-flow, only at the next start.
//
// Known limits: one copy takes about 4 GB of memory in a world, so two players
// want a machine with 16 GB. The layouts of other Kenshi UI mods aren't used.
Game.appid = 233860;
Game.minimumJanusVersion = "1.0.3";
Game.name = "Kenshi";
Game.maxPlayers = 2;               // KenshiCoop: one host, one other player
Game.exeName = "kenshi_x64.exe";   // not the mod editor beside it
Game.isolation = "full";
Game.borderless = false;
Game.goldberg = true;              // own Steam identity per player, no Workshop mods
Game.goldbergDisableLan = true;    // the mod has its own connection
Game.sideBySideFirst = true;
Game.resizeGame = "file";          // payload/JanusKenshi.dll: the window = the tile
Game.hostPlayer = 1;
Game.hostNote = "The shared world is saved in this profile";
Game.oskEnabled = true;            // character and save names
Game.janusInput = true;
Game.steamInput = false;           // keyboardMouse needs Janus input
// The bindings of the most used community layout for Kenshi on Steam, "Enclave -
// Kenshi Binding 1.0" by The Enclave (workshop 666500326; right trackpad ->
// right stick). Left out: what it has on a second layer behind a Steam
// Controller's rear grip (build, research, floors, game speed): they are
// buttons on Kenshi's screen.
Game.keyboardMouse = {
  leftStick: "wasd",               // camera
  rightStick: "mouse",
  mouseSpeed: 1200,
  buttons: {
    rt: "mouse1",                  // select, click
    lt: "mouse3",                  // order: move, attack, use
    a: "space",                    // pause
    b: "c",                        // stats
    x: "r",                        // stop
    y: "i",                        // inventory
    lb: "End", rb: "Home",         // zoom out, in
    l3: "F7",                      // hide the HUD
    r3: "mouse2",                  // hold + right stick: turn the camera
    left: "1", right: "2", up: "3", // characters 1-3
    down: "grave",                 // the whole group
    back: "m",                     // map
    start: "Escape",               // menu
  },
};
// The player's own copies (see onMirrorReady), not links into the install.
Game.mirrorExclude = ["mods", "save", "logs", "_screens"];

Janus.addOption("coop", {
  label: "Co-op mod (KenshiCoop)",
  description: "Both players share one world. Off = every player plays their " +
               "own plain Kenshi, and nothing is downloaded.",
  type: "bool", default: true});
Janus.addOption("importSave", {
  label: "Copy my save games into player 1's profile",
  description: "Copy the saves of your own Kenshi the first time, to carry on " +
               "with one of them together. They are copies: your real saves are " +
               "never changed. Worlds that need other mods won't load properly.",
  type: "bool", default: false});

Janus.addOption("uiScale", {
  label: "UI scale",
  description: "Kenshi draws its windows and HUD half as big in half a screen. " +
               "\"auto\" = as big as on a whole 1080p screen, as far as they fit (side " +
               "by side the HUD gets two rows). 1.0 = the game's own size.",
  type: "choice", choices: ["auto", "1.0", "1.25", "1.5", "1.75", "2.0"], default: "auto"});
Janus.addOption("fontSize", {
  label: "Text size",
  description: "Kenshi's own \"Font Size\" (its default is 3). \"auto\" = what fits the " +
               "size of the screen. \"keep\" = whatever each player set in the game's options.",
  type: "choice", choices: ["auto", "keep", "3", "5", "8", "10", "12", "14", "16"], default: "auto"});

const COOP = Janus.getOption("coop");
const PORT = 27800;

// Pinned: KenshiCoop refuses a connection between different versions, and is
// built against this generation of RE_Kenshi. Bump together, with a test.
const FILES = {
  re: {name: "RE_Kenshi_v0.3.5_loose.zip", glob: "RE_Kenshi_v0.3.5_loose*.zip",
       label: "RE_Kenshi 0.3.5", size: "21 MB",
       url: "https://github.com/BFrizzleFoShizzle/RE_Kenshi/releases/download/v0.3.5/RE_Kenshi_v0.3.5_loose.zip",
       sha256: "02245ec39c3a33872579e5d48067619223dfaa63d12b5329aa92d97532a46d6b"},
  coop: {name: "KenshiCoop-kit.zip", glob: "KenshiCoop-kit*.zip",
         label: "KenshiCoop 0.51", size: "0.4 MB",
         url: "https://github.com/nhoral/KenshiCoop/releases/download/v0.51/KenshiCoop-kit.zip",
         sha256: "4caa44f55a3d70c1b63a2841e9a60259dc2d8241b54b937e91d9ff91f3aee973"},
};
// MD5s from RE_Kenshi's config.json.
const MD5_65 = "df4a5a7ef8a29deb24b70e7b7f4a222a", MD5_68 = "8a03c256f0da1555d9cceb939b41530a";
const READY = "ready-re0.3.5-coop0.51";
const modsDir = ctx => ctx.profilesDir.replace(/\/profiles\/?$/, "") + `/mods/${ctx.appid}`;

const CONTROLS =
  "Left stick moves the camera, right stick the cursor (hold it in to turn the " +
  "camera). RT clicks, LT gives orders, LB/RB zoom, A pauses, X stops, " +
  "Y inventory, B stats, View map, D-pad picks characters in a squad, L3+R3 keyboard. Start is " +
  "the menu, but on the title screen it quits the game.";
const FIRST = !Janus.exists(`~/.local/share/janus/mods/233860/${READY}`);
Game.launchMessage = !COOP ? CONTROLS :
  (FIRST
    ? "First start: Janus downloads the co-op mod (22 MB, from GitHub) and " +
      "prepares the game. The screen stays on \"Starting\" for a minute or two. " +
      "Go back if you don't want that now.\n\n"
    : "") +
  "Player 1: New Game, left arrow to \"Multiplayer (Wanderer x2)\" (6 presses; a " +
  "normal start has nobody for player 2), or Continue. Player 2: wait at the main " +
  "menu, the world loads by itself. Then click the second squad tab and your " +
  "character's portrait.\n\n" + CONTROLS;

// --- getting the mods ---------------------------------------------------

// The first problem ends the setup for the whole session: the second player's
// hook repeats it (shown once) instead of waiting through the retries again.
let setupProblem = null;
function fail(text) {
  setupProblem = setupProblem || text;
  Janus.error(setupProblem);
}

const hashOf = (tool, f) => Janus.run([tool, f], {timeout: 120}).stdout.split(" ")[0].replace(/^\\/, "");

function downloadsDir() {
  try {
    const d = Janus.run(["xdg-user-dir", "DOWNLOAD"]).stdout.trim();
    if (d) return d;
  } catch (e) { /* not installed */ }
  return Janus.run(["sh", "-c", 'printf %s "$HOME"']).stdout + "/Downloads";
}

// What is still to be downloaded (unpacked mods and kept zips aren't).
const missingUrls = dir => [[FILES.re, "re_kenshi"], [FILES.coop, "kenshicoop"]]
  .filter(([f, d]) => !Janus.exists(`${dir}/${d}`) && !Janus.exists(`${dir}/dl/${f.name}`))
  .map(([f]) => f.url).join("\n");

// The verified zip: one the player downloaded in a browser, else GitHub's.
function getZip(dir, f) {
  const zip = `${dir}/dl/${f.name}`;
  if (Janus.exists(zip)) {
    if (hashOf("sha256sum", zip) === f.sha256) return zip;
    Janus.remove(zip, {force: true});
  }
  const own = downloadsDir();
  for (const c of Janus.glob(`${own}/${f.glob}`)) {
    if (hashOf("sha256sum", c) !== f.sha256) continue;
    Janus.log(`using ${c}`);
    Janus.copy(c, zip);
    return zip;
  }
  try {
    // Stopping the session waits for the download to notice: a dead connection
    // gives up after about 30 s.
    Janus.download(f.url, zip, {sha256: f.sha256, label: f.label, timeout: 10, retries: 2});
  } catch (e) {
    const full = /No space left|Errno 28/.test(e.message);
    fail(full
      ? `Kenshi: the disk is full, so ${f.label} couldn't be saved. Free about ` +
        "1 GB and start the game again."
      : `Kenshi: the co-op mod couldn't be downloaded (${f.label}).\n\n` +
        "Check the internet connection and start the game again: it carries on " +
        "from here.\n\n" +
        `Or download this yourself in a browser, leave it in ${own} (still zipped) ` +
        `and start again. Janus finds it there:\n${missingUrls(dir)}\n\n` +
        "To play without co-op, turn off \"Co-op mod\" in the game's options.\n\n" +
        `(${e.message.replace(/^.*?HandlerError: /, "")})`);
  }
  return zip;
}

// Unpacks into a temporary folder, renamed when complete: an interrupted setup
// never leaves half a mod behind.
function unpack(dir, f, dst, arrange) {
  if (Janus.exists(dst)) return;
  const zip = getZip(dir, f), tmp = `${dst}.tmp`;
  if (Janus.exists(tmp)) Janus.remove(tmp, {force: true});
  try {
    Janus.extract(zip, tmp);
    if (arrange) arrange(tmp);
    Janus.move(tmp, dst);
  } catch (e) {
    fail(`Kenshi: ${f.label} couldn't be unpacked. Check that the disk isn't ` +
         `full (about 1 GB is needed) and start the game again.\n\n(${e.message})`);
  }
}

// The kit is zipped with backslashes, which Linux takes as part of the file
// names ("KenshiCoop\KenshiCoop.dll" in the top folder).
function arrangeKit(tmp) {
  Janus.mkdir(`${tmp}/KenshiCoop`);
  for (const n of ["KenshiCoop.dll", "KenshiCoop.mod", "RE_Kenshi.json", "coop_config.json"]) {
    const flat = `${tmp}/KenshiCoop\\${n}`;
    if (Janus.exists(flat)) Janus.move(flat, `${tmp}/KenshiCoop/${n}`);
    if (!Janus.exists(`${tmp}/KenshiCoop/${n}`)) throw new Error(`${n} is missing in the kit`);
  }
}

// A Proton with files/bin/wine, for the patch tool.
function protonDir(ctx) {
  for (const id of [2180100, 1493710, 3658110, 2805730, 2348590]) {
    const d = Janus.appInstallDir(id);
    if (d && Janus.exists(`${d}/files/bin/wine`)) return d;
  }
  const g = Janus.glob(`${ctx.installDir}/../Proton*/files/bin/wine`)
    .concat(Janus.glob("~/.steam/steam/steamapps/common/Proton*/files/bin/wine"))
    .concat(Janus.glob("~/.steam/steam/compatibilitytools.d/*/files/bin/wine"));
  return g.length ? g[0].replace(/\/files\/bin\/wine$/, "") : null;
}

// The installed exe's MD5, once it's a version the mods can be used with.
function checkVersion(ctx) {
  const exe = `${ctx.installDir}/kenshi_x64.exe`;
  if (!Janus.exists(exe))
    fail("Kenshi: kenshi_x64.exe is missing. In Steam: right-click Kenshi -> Properties " +
         "-> Installed Files -> Verify integrity, then start again.");
  const md5 = hashOf("md5sum", exe);
  if (md5 !== MD5_65 && md5 !== MD5_68)
    fail("Kenshi: the co-op mod needs Kenshi 1.0.68 or 1.0.65 from Steam, and this is " +
         "another version (the game was updated, or its exe was changed).\n\n" +
         "Verify the game's files in Steam (Properties -> Installed Files) and look for " +
         "an update of this handler. To play without co-op, turn off \"Co-op mod\" in " +
         "the game's options.");
  return md5;
}

// Kenshi 1.0.65: the installed exe if it is that, else made from 1.0.68.
function ensureExe(ctx, dir, md5) {
  const src = `${ctx.installDir}/kenshi_x64.exe`, out = `${dir}/kenshi-1.0.65/kenshi_x64.exe`;
  if (Janus.exists(out)) return;
  const tmp = `${dir}/kenshi-1.0.65.tmp`;
  if (Janus.exists(tmp)) Janus.remove(tmp, {force: true});
  Janus.mkdir(tmp);
  if (md5 === MD5_65) {
    Janus.copy(src, `${tmp}/kenshi_x64.exe`);
  } else {
    const proton = protonDir(ctx);
    if (!proton)
      fail("Kenshi: Janus needs Proton to prepare the game. Install \"Proton " +
           "Experimental\" in Steam (Library -> Tools) and start again.");
    Janus.progress("Preparing Kenshi for the co-op mod (once)...");
    const win = p => "Z:" + p.replace(/\//g, "\\");
    const env = {WINEPREFIX: `${dir}/wineprefix`, WINEDEBUG: "-all",
                 WINEDLLOVERRIDES: "winemenubuilder.exe=d;mscoree=d;mshtml=d",
                 DISPLAY: "", WAYLAND_DISPLAY: "",
                 LD_LIBRARY_PATH: `${proton}/files/lib64:${proton}/files/lib`};
    let log = "";
    try {
      const r = Janus.run([`${proton}/files/bin/wine`, `${dir}/re_kenshi/tools/courgette64.exe`,
        "-apply", win(src), win(`${dir}/re_kenshi/tools/kenshi_x64.exe.patch`),
        win(`${tmp}/kenshi_x64.exe`)],
        {env: env, cwd: `${dir}/dl`, timeout: 600});   // leaves a courgette.log there
      log = (r.stdout + r.stderr).slice(-600);
    } catch (e) {
      log = e.message;
    }
    try { Janus.run([`${proton}/files/bin/wineserver`, "-k"], {env: env}); } catch (e) { /* gone */ }
    if (!Janus.exists(`${tmp}/kenshi_x64.exe`) || hashOf("md5sum", `${tmp}/kenshi_x64.exe`) !== MD5_65)
      fail("Kenshi: preparing the game for the co-op mod failed. Check that about 1 GB " +
           "of disk space is free and start again. To play without co-op, turn off " +
           `"Co-op mod" in the game's options.\n\n(${log})`);
  }
  Janus.move(tmp, `${dir}/kenshi-1.0.65`);
}

function ensureMods(ctx) {
  if (setupProblem) Janus.error(setupProblem);
  const dir = modsDir(ctx);
  if (Janus.exists(`${dir}/${READY}`)) return dir;
  const md5 = checkVersion(ctx);           // before downloading anything
  Janus.mkdir(`${dir}/dl`);
  unpack(dir, FILES.re, `${dir}/re_kenshi`);
  unpack(dir, FILES.coop, `${dir}/kenshicoop`, arrangeKit);
  ensureExe(ctx, dir, md5);
  Janus.writeFile(`${dir}/${READY}`, "");
  for (const d of ["dl", "wineprefix"])
    if (Janus.exists(`${dir}/${d}`)) Janus.remove(`${dir}/${d}`, {force: true});
  return dir;
}

// --- each launch ----------------------------------------------------------

// kenshi_x64.exe needs the Visual C++ 2010 MFC DLL, or it quits at once without
// a word. Steam installs it on the first Play from Steam, but already makes the
// Wine prefix when it installs the game, so Janus's own "start it from Steam
// once" step sees nothing to do (2026-12-18). The DLL goes beside the exe:
// a player's prefix may be older than Steam's setup.
const MFC = "mfc100u.dll";
function addRuntime(ctx) {
  const rel = `drive_c/windows/system32/${MFC}`;
  const dll = [`${ctx.installDir}/../../compatdata/${ctx.appid}/pfx/${rel}`, `${ctx.winePrefix}/${rel}`]
    .find(f => Janus.exists(f));
  if (!dll)
    fail("Kenshi needs one start from Steam first, so that Steam installs what the game " +
         "needs (Visual C++).\n\nIn Steam, press Play on Kenshi and pick \"Play Kenshi\". " +
         "When the game opens, or Steam says \"Processing Vulkan shaders\", you can close or " +
         "cancel it. Then start it here again.");
  Janus.copy(dll, `${ctx.gameDir}/${MFC}`);
}

Game.onMirrorReady = function (ctx) {
  if (setupProblem) Janus.error(setupProblem);
  addRuntime(ctx);
  // The list of enabled mods. Also when empty: writing it makes data/ a real
  // folder of links, so what Kenshi writes there (mods.cfg, __mods.list) stays
  // in the mirror instead of reaching the Steam install.
  Janus.writeFile(`${ctx.gameDir}/data/mods.cfg`, COOP ? "KenshiCoop.mod\r\n" : "");
  for (const d of ["mods", "save", "logs", "_screens"]) Janus.mkdir(`${ctx.gameDir}/${d}`);
  // The interface's layouts: JanusKenshi.dll writes them for the tile's size
  // from the originals. (Writing one makes layout/ a real folder first.)
  const gui = `${ctx.gameDir}/data/gui`;
  Janus.copy(`${ctx.installDir}/data/gui/layout`, `${ctx.gameDir}/janus_layout`);
  Janus.writeFile(`${gui}/layout/janus.txt`, "Written by payload/JanusKenshi.dll for the size of the window.\n");
  // Ogre loads every plugin listed: RE_Kenshi's way in, and JanusKenshi.dll's.
  Janus.copy(Janus.payloadPath("JanusKenshi.dll"), `${ctx.gameDir}/JanusKenshi.dll`);
  Janus.writeFile(`${ctx.gameDir}/Plugins_x64.cfg`, ["PluginFolder=.\\"]
    .concat(COOP ? ["Plugin=RE_Kenshi"] : [],
            ["Plugin=JanusKenshi", "Plugin=RenderSystem_Direct3D11_x64",
             "Plugin=Plugin_ParticleUniverse_x64", "Plugin=Plugin_Terrain_x64", ""]).join("\r\n"));
  if (!COOP) return;
  if (ctx.instance > 2)
    Janus.error("Kenshi: the co-op mod is for two players. Start again with two, or " +
                "turn off \"Co-op mod\" in the game's options.");
  const dir = ensureMods(ctx);
  const put = (from, to) => {
    if (Janus.exists(to)) Janus.remove(to, {force: true});   // a link into the install
    Janus.copy(from, to);
  };
  put(`${dir}/kenshi-1.0.65/kenshi_x64.exe`, `${ctx.gameDir}/kenshi_x64.exe`);
  for (const f of ["RE_Kenshi.dll", "KenshiLib.dll", "CompressToolsLib.dll", "RE_Kenshi"])
    put(`${dir}/re_kenshi/install/${f}`, `${ctx.gameDir}/${f}`);
  put(`${dir}/kenshicoop/KenshiCoop`, `${ctx.gameDir}/mods/KenshiCoop`);
  // JSON despite its name; missing settings get RE_Kenshi's defaults.
  Janus.writeJson(`${ctx.gameDir}/RE_Kenshi.ini`,
                  {CheckUpdates: false, OpenSettingOnStart: false, SkipSplashScreens: true});
};

// "Font Size" for the tile. Text also follows the UI scale (JanusKenshi.dll);
// narrow wide tiles (quarters) have HUD panels half as wide, so less.
function autoFont(ctx) {
  const w = ctx.width || 1920, h = ctx.height || 1080;
  if (uiScale(ctx) <= 1) return 8;
  if (w * 10 < h * 13) return 4;
  return w >= 1400 ? 4 : 2;
}
const uiScale = ctx => ctx.options.uiScale === "auto" ? 2 : parseFloat(ctx.options.uiScale);

// settings.cfg and controls.cfg live in the game folder, and the mirror is
// rebuilt every launch: keep each player's in their Wine prefix, linked in
// (the rest of ctx.saveRoot isn't visible inside the game's container).
const configDir = ctx => `${ctx.winePrefix}/drive_c/janus_kenshi_config`;
function keepSettings(ctx) {
  const dir = configDir(ctx), file = `${dir}/settings.cfg`;
  Janus.mkdir(dir);
  let lines = Janus.exists(file) ? Janus.readLines(file).map(l => l.trimEnd()).filter(l => l) : [];
  const get = k => (lines.find(l => l.startsWith(k + "=")) || "").slice(k.length + 1);
  const set = (k, v) => {
    const i = lines.findIndex(l => l.startsWith(k + "="));
    if (i < 0) lines.push(`${k}=${v}`); else lines[i] = `${k}=${v}`;
  };
  if (ctx.options.fontSize !== "keep")
    set("font size2", ctx.options.fontSize === "auto" ? autoFont(ctx) : ctx.options.fontSize);
  // Music in player 1's game only; the volume comes back when this profile
  // plays as player 1.
  const note = `${dir}/janus-music-volume.txt`;
  if (ctx.instance > 1) {
    if (!Janus.exists(note)) Janus.writeFile(note, get("Music volume") || "0.5");
    set("Music volume", "0");
  } else if (Janus.exists(note)) {
    set("Music volume", Janus.readFile(note).trim() || "0.5");
    Janus.remove(note, {force: true});
  }
  Janus.writeFile(file, lines.join("\r\n") + "\r\n");
  const links = ["settings.cfg"];
  if (Janus.exists(`${dir}/controls.cfg`)) links.push("controls.cfg");
  for (const f of links) {
    if (Janus.exists(`${ctx.gameDir}/${f}`)) Janus.remove(`${ctx.gameDir}/${f}`, {force: true});
    Janus.symlink(`${dir}/${f}`, `${ctx.gameDir}/${f}`);
  }
}

// Saves: "User Save Location" (on by default) = the player's Wine prefix.
const SAVES = "drive_c/users/steamuser/AppData/Local/kenshi/save";
const savesIn = dir => Janus.glob(`${dir}/*/quick.save`).map(f => f.split("/").slice(-2)[0]);

function importSaves(ctx) {
  if (!ctx.options.importSave || ctx.instance !== 1) return;
  const dst = `${ctx.winePrefix}/${SAVES}`;
  if (savesIn(dst).length) return;
  for (const src of [`${ctx.installDir}/../../compatdata/${ctx.appid}/pfx/${SAVES}`, `${ctx.installDir}/save`])
    for (const name of savesIn(src)) {
      if (Janus.exists(`${dst}/${name}`)) continue;
      Janus.copy(`${src}/${name}`, `${dst}/${name}`);
      Janus.log(`copied save ${name}`);
    }
}

// KenshiCoop's joining game loads the host's world only once Kenshi says that
// saves exist (engine::savesReady, v0.51), so a player without any would wait at
// the main menu for ever (2026-12-18). An empty quick.save is enough; it goes
// again once there are real saves, or when the profile hosts.
const PLACEHOLDER = "waiting for player 1";
function joinPlaceholder(ctx) {
  const dir = `${ctx.winePrefix}/${SAVES}`, mine = `${dir}/${PLACEHOLDER}`;
  const real = savesIn(dir).filter(n => n !== PLACEHOLDER);
  if (COOP && ctx.instance > 1 && !real.length) Janus.writeFile(`${mine}/quick.save`, "");
  else if (Janus.exists(mine)) Janus.remove(mine, {force: true});
}

Game.profileInfo = function (ctx) {
  const names = savesIn(`${ctx.saveRoot}/compatdata/pfx/${SAVES}`)
    .filter(n => n !== PLACEHOLDER);
  if (!names.length) return null;
  const own = names.filter(n => !/^(autosave|quicksave)/i.test(n));
  const shown = (own.length ? own : names).slice(0, 2).join(", ");
  return `${names.length} save${names.length > 1 ? "s" : ""}: ${shown}`.slice(0, 60);
};

// The launcher's settings. It squares windows taller than wide and refuses
// heights up to 600, so it gets a size every screen has; JanusKenshi.dll then
// makes the window the tile's size, and follows it when players join or leave.
function writeVideo(ctx) {
  Janus.writeFile(`${ctx.gameDir}/kenshi.cfg`, [
    "Render System=Direct3D11 Rendering Subsystem", "",
    "[Direct3D11 Rendering Subsystem]", "Border=None", "Full Screen=No", "VSync=No",
    "Video Mode=1280 x 720 @ 32-bit colour [0]", ""].join("\r\n"));
  ctx.env.JANUS_UI_SCALE = String(uiScale(ctx));
  if (ctx.width && ctx.height) ctx.env.JANUS_KENSHI_SIZE = `${ctx.width}x${ctx.height}`;
}

// Kenshi's launcher dialog only takes a mouse: press its OK.
Game.onInstanceStarted = function (ctx) {
  Janus.spawn(["python3", "-I", Janus.payloadPath("press_ok.py"), String(ctx.rank)]);
};

// Key changes are written beside the exe: keep them for the next launch.
Game.onInstanceExit = function (ctx) {
  const f = `${ctx.gameDir}/controls.cfg`, kept = `${configDir(ctx)}/controls.cfg`;
  if (!Janus.exists(kept) && Janus.exists(f)) Janus.copy(f, kept);
};

Game.play = function (ctx) {
  writeVideo(ctx);
  keepSettings(ctx);
  importSaves(ctx);
  joinPlaceholder(ctx);
  if (!COOP) return;
  Object.assign(ctx.env, {
    KENSHICOOP_MODE: ctx.instance === 1 ? "host" : "join",
    KENSHICOOP_TRANSPORT: "udp",
    KENSHICOOP_IP: "127.0.0.1",
    KENSHICOOP_PORT: String(PORT),
    KENSHICOOP_AUTOCONNECT: "1",
  });
};

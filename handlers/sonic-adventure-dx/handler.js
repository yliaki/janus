// Sonic Adventure DX — Windows, Proton. Co-op through the Multiplayer mod
// (kellsnc/sadx-multiplayer, by Kell and Sora): up to 4 players in ONE game
// with its own split screen. Janus runs one copy over the players' tiles and
// gives it every player's controller (Game.localMultiplayer).
//
// The mod needs the SADX Mod Loader (X-Hax), which only runs on the 2004 PC
// version. Janus turns the Steam version into that itself, the way the
// community's SADX Mod Installer does, without touching the Steam install:
//   1. downloads the installer's Steam conversion data (steam_tools.7z:
//      an HDiffPatch directory patch + ffmpeg.exe), the Mod Loader and the
//      Multiplayer mod (all sha256-pinned);
//   2. applies the patch with hpatchz (payload/tools/hpatchz, built from
//      HDiffPatch v5.1.3 with tools/hdiffpatch-case-insensitive.patch: the
//      patch names voice_jp/wma, the Steam install VOICE_JP/WMA) into
//      ~/.local/share/janus/mods/71250/: sonic.exe (2004 US) and the
//      changed data files;
//   3. converts the movies (.SFD -> system/*.mpg) with the installer's
//      ffmpeg.exe under Proton's Wine (as SteamHelper.exe does);
//   4. builds the "2004 master": a tree of links to the Steam files with the
//      converted files on top, the Mod Loader installed (system/CHRMODELS.dll
//      = loader, CHRMODELS_orig.dll = the game's) and the mod in mods/.
// Done once (a few minutes); kept until the conversion version changes.
// Each launch: the per-player mirror links into the master; its own
// mods/.modloader/profiles (resolution = the game's screen, the mod on) and
// SAVEDATA (in the player's Wine prefix).
//
// Multiplayer menu: in the mod's menu (main menu -> Multiplayer, once the
// save file has a level completed) pick Co-op or Battle; each player
// presses a button on their controller to join.
Game.appid = 71250;
Game.minimumJanusVersion = "1.0.3";
Game.name = "Sonic Adventure DX";
Game.maxPlayers = 4;
Game.isolation = "full";
Game.borderless = false;
Game.goldberg = false;             // its steam_api.dll crashed the game
Game.mirror = true;                // the per-player 2004 folder (see above)

Janus.addOption("multiplayer", {
  label: "Multiplayer mod (split screen in one game)",
  description: "On: one game over the whole screen with every player's " +
               "controller, split screen by the Multiplayer mod (Co-op / " +
               "Battle in its menu). Off: every player plays their own game.",
  type: "bool", default: true});

const STAGES = {"Emerald Coast": "emeraldcoast", "Windy Valley": "windyvalley",
  "Casinopolis": "casinopolis", "Ice Cap": "icecap", "Twinkle Park": "twinklepark",
  "Speed Highway": "speedhighway", "Red Mountain": "redmountain", "Sky Deck": "skydeck",
  "Lost World": "lostworld", "Final Egg": "finalegg", "Hot Shelter": "hotshelter",
  "Twinkle Circuit": "twinklecircuit"};
const CHARACTERS = ["sonic", "tails", "knuckles", "amy", "big", "gamma"];
Janus.addOption("startIn", {
  label: "Start in",
  description: "Multiplayer: start every player straight in this stage " +
               "(the mod's menu only offers stages your save has cleared). " +
               "\"menu\" = the normal title screen and the mod's Multiplayer " +
               "menu. Progress isn't saved in a direct start.",
  type: "choice", choices: ["menu"].concat(Object.keys(STAGES)), default: "Emerald Coast"});
Janus.addOption("mode", {
  label: "Mode (direct start)",
  description: "Co-op: shared lives, you win together. Battle: race each other.",
  type: "choice", choices: ["coop", "battle"], default: "coop"});
Janus.addOption("characters", {
  label: "Characters (direct start)",
  description: "Players 1-4 in order, comma-separated: sonic, tails, " +
               "knuckles, amy, big, gamma.",
  type: "string", default: "sonic,tails,knuckles,amy"});

const MULTI = Janus.getOption("multiplayer");
Game.localMultiplayer = MULTI;
Game.launchMessage = MULTI
  ? "First start: Janus converts the game for mods (a few minutes, once).\n\n" +
    (Janus.getOption("startIn") === "menu"
      ? "Playing together: main menu -> Multiplayer (it offers the stages " +
        "your save has cleared), then Co-op or Battle; every player presses " +
        "A on their controller to join. The screen splits by itself."
      : `Everyone starts in ${Janus.getOption("startIn")}, split screen, each ` +
        "with their own controller (option \"Start in\": a stage, or the menu).")
  : "Every player plays their own game.";

// Bump when the conversion changes: the master is rebuilt.
const CONVERT_VERSION = "1";
const SETUP = "https://dcmods.unreliable.network/owncloud/data/PiKeyAr/files/Setup/data";
const FILES = {
  steamTools: {url: `${SETUP}/steam_tools.7z`,
               sha256: "2858c3b6e40fe25e609ed7bc9bc88df8cdcc98f040d5a92b9d7da9acea8b32dd",
               label: "SADX conversion data"},
  loader: {url: "https://github.com/X-Hax/sadx-mod-loader/releases/download/677/SADXModLoader.7z",
           sha256: "06cd4e55ef64f83c136d5a10cfb01574f30437ba0de1c63d6a9a89ff8259af54",
           label: "SADX Mod Loader"},
  multi: {url: "https://github.com/kellsnc/sadx-multiplayer/releases/download/v1.0.6/sadx-multiplayer.7z",
          sha256: "df38d1801dcf9529d37e8dae5ecba5de7098db627bd345e43fc0fed468c366d2",
          label: "SADX Multiplayer mod"},
};
// Steam movie -> 2004 file name (SteamHelper.exe).
const MOVIES = {"system/SA1.SFD": "system/SA1.mpg", "system/SA2.SFD": "system/SA2.mpg",
  "system/SA3.SFD": "system/SA3.mpg", "system/SA4.SFD": "system/SA4.mpg",
  "system/SA5.SFD": "system/SA5.mpg", "system/SA6.SFD": "system/SA6.mpg",
  "system/SA7.SFD": "system/SA7.mpg", "system/SA8.SFD": "system/SA8.mpg",
  "DLC/re-us2.sfd": "system/RE-US.mpg", "DLC/re-jp2.sfd": "system/RE-JP.mpg"};

const modsDir = ctx => ctx.profilesDir.replace(/\/profiles\/?$/, "") + `/mods/${ctx.appid}`;
const masterDir = ctx => `${modsDir(ctx)}/sadx2004`;

function fetch(ctx, key) {
  const f = FILES[key];
  const dst = `${modsDir(ctx)}/dl/${f.url.split("/").pop()}`;
  if (!Janus.exists(dst)) Janus.download(f.url, dst, {sha256: f.sha256, label: f.label, timeout: 120});
  return dst;
}

// A Proton with files/bin/wine, for ffmpeg.exe.
function protonWine() {
  for (const id of [1493710, 2805730, 2348590, 2230260, 1887720]) {
    const d = Janus.appInstallDir(id);
    if (d && Janus.exists(`${d}/files/bin/wine`)) return d;
  }
  const g = Janus.glob(`${Janus.appInstallDir(1493710) || "/nonexistent"}/../Proton*/files/bin/wine`);
  return g.length ? g[0].replace(/\/files\/bin\/wine$/, "") : null;
}

// Python helpers run on the host (file trees with thousands of entries).
const PY_TREE = `
import os, sys, shutil
src, patched, dst = sys.argv[1:4]
# 1. links to every Steam file, real dirs
for root, dirs, files in os.walk(src):
    rel = os.path.relpath(root, src)
    os.makedirs(os.path.join(dst, rel), exist_ok=True)
    for f in files:
        os.symlink(os.path.join(root, f), os.path.join(dst, rel, f))
# 2. the patched files on top, matching existing names case-insensitively
def resolve(base, rel):
    cur = base
    for part in rel.split(os.sep):
        names = {n.lower(): n for n in os.listdir(cur)} if os.path.isdir(cur) else {}
        cur = os.path.join(cur, names.get(part.lower(), part))
    return cur
for root, dirs, files in os.walk(patched):
    rel = os.path.relpath(root, patched)
    for f in files:
        target = resolve(dst, os.path.normpath(os.path.join(rel, f)))
        os.makedirs(os.path.dirname(target), exist_ok=True)
        if os.path.lexists(target):
            os.remove(target)
        shutil.copy2(os.path.join(root, f), target)
`;

function ensureMaster(ctx) {
  const master = masterDir(ctx), stamp = `${master}/.janus-converted`;
  if (Janus.exists(stamp) && Janus.readFile(stamp).trim() === CONVERT_VERSION) return master;
  const mods = modsDir(ctx);
  Janus.log("Sonic Adventure DX: converting the Steam version to 2004 for the Mod Loader (once)");
  for (const d of [master, `${mods}/patched`, `${mods}/steam_tools`])
    if (Janus.exists(d)) Janus.remove(d, {force: true});

  // 1. conversion patch
  Janus.extract(fetch(ctx, "steamTools"), `${mods}/steam_tools`);
  // A handler installed from the hub has lost the file's executable bit.
  Janus.run(["chmod", "+x", Janus.payloadPath("tools/hpatchz")]);
  const hp = Janus.run([Janus.payloadPath("tools/hpatchz"), "-f", ctx.installDir + "/",
                        `${mods}/steam_tools/patch_steam_inst.dat`, `${mods}/patched/`],
                       {timeout: 900});
  if (hp.code !== 0 || !Janus.exists(`${mods}/patched/sonic.exe`))
    Janus.error("Sonic Adventure DX: the conversion patch failed (in Steam: right-click " +
                "the game -> Properties -> Installed Files -> Verify integrity, then " +
                "try again).\n\n" + (hp.stdout + hp.stderr).slice(-800));

  // 2. the 2004 tree
  const tree = Janus.run(["python3", "-I", "-c", PY_TREE, ctx.installDir, `${mods}/patched`, master],
                         {timeout: 600});
  if (tree.code !== 0) Janus.error("Sonic Adventure DX: building the 2004 folder failed:\n" + tree.stderr.slice(-800));

  // 3. movies (ffmpeg.exe under Wine, SteamHelper's settings)
  const proton = protonWine();
  if (!proton) {
    Janus.warn("No Proton found to convert the movies with; the game runs without its movies.");
  } else {
    const env = {WINEPREFIX: `${mods}/wineprefix`, WINEDEBUG: "-all",
                 WINEDLLOVERRIDES: "winemenubuilder.exe=d;mscoree=d;mshtml=d",
                 DISPLAY: "", WAYLAND_DISPLAY: "",
                 LD_LIBRARY_PATH: `${proton}/files/lib64:${proton}/files/lib`};
    const winPath = p => "Z:" + p.replace(/\//g, "\\");
    for (const [from, to] of Object.entries(MOVIES)) {
      const src = Janus.glob(`${ctx.installDir}/${from.replace(/[A-Za-z]/g, c => `[${c.toLowerCase()}${c.toUpperCase()}]`)}`)[0];
      if (!src) continue;
      Janus.log(`Sonic Adventure DX: converting movie ${from}`);
      const r = Janus.run([`${proton}/files/bin/wine`, `${mods}/steam_tools/ffmpeg.exe`,
        "-y", "-hide_banner", "-loglevel", "error", "-r", "29.97", "-c:a", "adpcm_adx",
        "-i", winPath(src), "-vcodec", "mpeg1video", "-s", "640x480", "-aspect", "4/3",
        "-acodec", "mp2", "-b:v", "4000k", winPath(`${master}/${to}`)], {env: env, timeout: 900});
      if (!Janus.exists(`${master}/${to}`))
        Janus.warn(`Sonic Adventure DX: movie ${from} wasn't converted (${(r.stderr || "").slice(-300)})`);
    }
    Janus.run([`${proton}/files/bin/wineserver`, "-k"], {env: env});
  }

  // 4. Mod Loader + Multiplayer mod
  const ml = `${master}/mods/.modloader`;
  Janus.extract(fetch(ctx, "loader"), ml);
  const chr = Janus.glob(`${master}/[Ss][Yy][Ss][Tt][Ee][Mm]/[Cc][Hh][Rr][Mm][Oo][Dd][Ee][Ll][Ss].[Dd][Ll][Ll]`)[0];
  if (!chr) Janus.error("Sonic Adventure DX: system/CHRMODELS.DLL is missing after the conversion.");
  const sys = chr.replace(/\/[^/]+$/, "");
  Janus.copy(chr, `${sys}/CHRMODELS_orig.dll`);
  Janus.remove(chr, {force: true});
  Janus.copy(`${ml}/SADXModLoader.dll`, `${sys}/CHRMODELS.dll`);
  Janus.extract(fetch(ctx, "multi"), `${master}/mods`);
  Janus.writeFile(stamp, CONVERT_VERSION + "\n");
  Janus.log("Sonic Adventure DX: conversion done");
  return master;
}

function profileJson(ctx) {
  const w = ctx.width || 1920, h = ctx.height || 1080;
  return {
    SettingsVersion: 3,
    Graphics: {SelectedScreen: 0, HorizontalResolution: w, VerticalResolution: h,
               ScreenMode: 0, CustomWindowWidth: w, CustomWindowHeight: h,
               EnableVsync: true, EnablePauseOnInactive: false,
               EnableResizableWindow: true, RenderBackend: 0, EnableUIScaling: true},
    Controller: {EnabledInputMod: true},
    Sound: {EnableBassMusic: true, EnableBassSFX: true, SEVolume: 100},
    Patches: {},
    DebugSettings: {EnableDebugConsole: false, EnableDebugFile: true, EnableDebugCrashLog: true},
    TestSpawn: {GameTextLanguage: 1, GameVoiceLanguage: 1},
    EnabledMods: MULTI ? ["sadx-multiplayer"] : [],
  };
}

const PY_MIRROR = `
import os, sys
mirror, master = sys.argv[1:3]
keep = {'disable_overlay.txt'}
for n in os.listdir(mirror):
    p = os.path.join(mirror, n)
    if n in keep: continue
    if os.path.islink(p) or os.path.isfile(p): os.remove(p)
    else:
        import shutil; shutil.rmtree(p)
for n in os.listdir(master):
    if n.lower() in ('mods', 'savedata') or n.startswith('.janus'): continue
    os.symlink(os.path.join(master, n), os.path.join(mirror, n))
os.makedirs(os.path.join(mirror, 'mods', '.modloader', 'profiles'))
for n in os.listdir(os.path.join(master, 'mods')):
    if n != '.modloader':
        os.symlink(os.path.join(master, 'mods', n), os.path.join(mirror, 'mods', n))
for n in os.listdir(os.path.join(master, 'mods', '.modloader')):
    if n != 'profiles':
        os.symlink(os.path.join(master, 'mods', '.modloader', n),
                   os.path.join(mirror, 'mods', '.modloader', n))
`;

Game.buildEnvironment = function (ctx, env) {
  // The container must see the 2004 master the mirror links into.
  const rw = (env.PRESSURE_VESSEL_FILESYSTEMS_RW || "").split(":").filter(Boolean);
  rw.push(modsDir(ctx));
  env.PRESSURE_VESSEL_FILESYSTEMS_RW = rw.join(":");
  return {env: env};
};

Game.onMirrorReady = function (ctx) {
  const master = ensureMaster(ctx);
  const r = Janus.run(["python3", "-I", "-c", PY_MIRROR, ctx.gameDir, master], {timeout: 120});
  if (r.code !== 0) Janus.error("Sonic Adventure DX: preparing the game folder failed:\n" + r.stderr.slice(-800));
  const prof = `${ctx.gameDir}/mods/.modloader/profiles`;
  Janus.writeJson(`${prof}/Profiles.json`,
                  {ProfileIndex: 0, ProfilesList: [{Name: "Default", Filename: "Default.json"}]});
  Janus.writeJson(`${prof}/Default.json`, profileJson(ctx));
  // Saves: the player's own, kept in their Wine prefix.
  const saves = `${ctx.winePrefix}/drive_c/janus_sadx_savedata`;
  Janus.mkdir(saves);
  // A direct start writes its save as "(null)" (no file was created first).
  if (Janus.exists(`${saves}/(null)`)) Janus.remove(`${saves}/(null)`, {force: true});
  Janus.symlink(saves, `${ctx.gameDir}/SAVEDATA`);
};

Game.buildCommand = function (ctx) {
  const cmd = [`${ctx.gameDir}/sonic.exe`];
  const n = ctx.numPlayers || 1;
  if (MULTI && n > 1 && Janus.getOption("startIn") !== "menu") {
    // The Mod Loader's and the mod's direct start (their docs' command lines).
    const chars = String(Janus.getOption("characters") || "").toLowerCase().split(",")
      .map(c => c.trim()).filter(c => CHARACTERS.includes(c));
    while (chars.length < n) chars.push(CHARACTERS[chars.length % CHARACTERS.length]);
    cmd.push("-l", STAGES[Janus.getOption("startIn")], "-c", chars[0],
             "--multi", String(n), Janus.getOption("mode"));
    for (let i = 0; i < n; i++) cmd.push(`-p${i + 1}`, chars[i]);
  }
  return cmd;
};

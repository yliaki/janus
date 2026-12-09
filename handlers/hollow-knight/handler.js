// Hollow Knight — Unity 6 (Mono), Windows build under Proton. The game has
// no multiplayer; co-op comes from HKMultiplayer
// (github.com/Yesid-Robayo/HKMultiplayerMOD, MIT, beta): a shared world —
// enemies, bosses, progress, levers, doors, revives, travel — synchronised
// between up to 4 players, on the CURRENT game version (1.5.12620; the old
// HKMP handler needed the 1.5.78 beta branch). It brings its own Modding API
// build for Unity 6.
//
// Janus doesn't ship the mod: the first launch downloads the pinned release
// below (sha256-checked) into ~/.local/share/janus/mods/367520/, and every
// instance's mirror gets a real copy of hollow_knight_Data/Managed with the
// package's files/hollow_knight_Data/Managed over it (Modding API +
// Mods/HKMultiplayer). The Steam install is never written.
//
// Joining, through Goldberg's emulated Steam (each instance is a "Steam
// friend" of the others over loopback LAN discovery):
//   host: main menu > Multiplayer > Host a world > New world (or one) >
//         Create and host;
//   others, at the main menu: Multiplayer > Join a world > "Join <host>".
// The mod's Steam invite (Pause > Multiplayer > Invite Steam friends) also
// works: with goldbergInvites every other instance accepts it and joins
// from its main menu. Fallback by IP: 127.0.0.1, port 26950 + the game code
// the host shows (typed with the on-screen keyboard).
//
// The guest's friends list is read when "Join a world" opens: if the host
// wasn't in its world yet, go back and open it again.
//
// Coop worlds live in the HOST's profile (persistentDataPath/HKMultiplayer/
// Mundos); a guest's character is saved inside the host's world.
//
// Text size (handlers/hollow-knight/plugin/JanusHkText.cs, a Modding API mod
// of Janus's own, payload/JanusHkText): the game draws its HUD and menus in a
// 16:9 area, so in a 2-4 player tile everything is half its 1080p size and
// descriptions/dialogue are ~10 px tall. The mod enlarges word-wrapped text
// (dialogue, lore tablets, item/charm descriptions) by the "textScale"
// option; menus and the HUD are already in proportion and are left alone.
// It needs the Modding API, so that comes along even with coop off.
// Validated 2026-12-09 (1920x540): descriptions 1.5x and still inside their
// pane; the intro poem, menus and HUD unchanged. New profiles skip the first
// run's overscan and brightness screens (PlayerPrefs seeded).
//
// Validated 2026-12-07 (headless gamescope, fake pads, 2 x 1920x540): mod
// loads in both, each pad drives only its tile, P2 joins P1's world through
// Goldberg, each sees the other knight move live; 8+ min without a freeze
// once ENABLE_GAMESCOPE_WSI=0 (see play()). NOTES.md "Hollow Knight (367520):
// HKMultiplayer on 1.5.12620".
Game.appid = 367520;
Game.minimumJanusVersion = "1.0.2";
Game.name = "Hollow Knight";
Game.maxPlayers = 4;               // the mod's limit
Game.exeName = "hollow_knight.exe";
// No Game.resizeGame: the Unity plugin needs BepInEx, whose MonoMod/Cecil
// clash with the Modding API's, and the game keeps a 16:9 picture anyway.
Game.isolation = "full";
Game.borderless = false;
Game.steamInputFilter = false;
Game.goldberg = true;              // mirror (mods) + a Steam identity per player
Game.goldbergDisableLan = false;   // the instances must see each other as friends
Game.goldbergInvites = true;       // the mod's "Invite Steam friends" pulls the others in
Game.oskEnabled = true;            // join by IP needs the game code typed
Game.mirrorCopyInstead = ["hollow_knight_Data/Managed"];  // the mod replaces files here
Game.launchMessage =
  "Multiplayer comes from the HKMultiplayer mod.\n\n" +
  "Host: Multiplayer → Host a world → New world → Create and host.\n" +
  "Everyone else, at the main menu: Multiplayer → Join a world → " +
  "\"Join <host's name>\".\n" +
  "Or, once in the world, the host pauses → Multiplayer → Invite Steam " +
  "friends: the others join by themselves.";

const MOD = {
  version: "0.52.2",
  url: "https://github.com/Yesid-Robayo/HKMultiplayerMOD/releases/download/v0.52.2/HKMultiplayer-0.52.2.zip",
  sha256: "a4201899852c31e867d3f1af22cf0d09fa637e5c9f2b92125a9852ed22730c21",
  label: "HKMultiplayer 0.52.2",
  dir: "HKMultiplayer-0.52.2",
};
const GAME_VERSION = "1.5.12620";
const MANAGED = "hollow_knight_Data/Managed";

Janus.addOption("coop", {
  label: "Multiplayer mod (HKMultiplayer)",
  description: "Load the HKMultiplayer mod so the players share one world " +
               "(needs Hollow Knight " + GAME_VERSION + ", the current Steam " +
               "version). Off = plain Hollow Knight, each player alone.",
  type: "bool", default: true});
Janus.addOption("textScale", {
  label: "Bigger text",
  description: "Make dialogue, lore tablets and item/charm descriptions " +
               "bigger, to read them from the sofa: the game shrinks all its " +
               "text with the window, to half size in a split screen. " +
               "\"auto\" = 1.5x in a half or quarter of a 1080p screen. 1.0 = off " +
               "(and no Modding API when the multiplayer mod is off).",
  type: "choice", choices: ["auto", "1.0", "1.25", "1.5", "1.75", "2.0"], default: "auto"});
// The text factor for this tile: 1.5 at a 16:9-equivalent height of 540,
// 1 at full 1080p (the game shows a 16:9 picture: height min(h, w*9/16)).
function textScale(ctx) {
  const o = ctx.options.textScale;
  if (o && o !== "auto") return parseFloat(o) || 1;
  if (!ctx.width || !ctx.height) return 1;
  const eff = Math.min(ctx.height, ctx.width * 9 / 16);
  return Math.min(1.5, Math.max(1, Math.round(1080 / eff * 0.75 * 4) / 4));
}
const needsApi = ctx => ctx.options.coop || textScale(ctx) > 1;

Janus.addOption("importSave", {
  label: "Copy my save into",
  description: "Copy your real saves (all four slots) into a player's " +
               "profile the first time it plays: \"all\" = every profile, " +
               "\"first\" = only the Steam account's player. It is a copy: " +
               "your real saves are never written. A coop world can start " +
               "from one of these slots (Host a world → New world). " +
               "\"none\" = fresh start.",
  type: "choice", choices: ["all", "first", "none"], default: "first"});

const modsDir = ctx => ctx.profilesDir.replace(/\/profiles\/?$/, "") + `/mods/${ctx.appid}`;

// --- Mod version: "pinned" (tested here, sha256-checked) or "latest" --------
Janus.addOption("modVersion", {
  label: "Mod version",
  description: "\"pinned\" = the version this handler was tested with (its " +
               "download is checked). \"latest\" = the newest release, looked " +
               "up at launch (at most once an hour): not checked and not " +
               "tested with this handler; every player needs the same version.",
  type: "choice", choices: ["pinned", "latest"], default: "pinned"});

// The newest release of something, resolved by resolve() and remembered for
// an hour in the mods dir (offline: the last answer, else null = pinned).
function cachedLatest(ctx, key, resolve) {
  const f = `${modsDir(ctx)}/latest-${key}.json`;
  let c = null;
  if (Janus.exists(f)) {
    try { c = Janus.readJson(f); } catch (e) { c = null; }
  }
  if (c && Date.now() - c.time < 3600 * 1000) return c.value;
  try {
    const value = resolve();
    Janus.writeJson(f, {time: Date.now(), value});
    Janus.log(`latest ${key}: ${JSON.stringify(value)}`);
    return value;
  } catch (e) {
    Janus.log(`latest ${key}: lookup failed (${e.message}); using ` +
              (c ? "the last known one" : "the pinned version"));
    return c ? c.value : null;
  }
}

// Newest GitHub release of repo (a stable one if any, else a pre-release):
// {tag, assets: {name: url}}.
function githubNewest(repo) {
  const all = Janus.fetchJson(`https://api.github.com/repos/${repo}/releases?per_page=10`)
    .filter(r => !r.draft);
  const r = all.find(r => !r.prerelease) || all[0];
  if (!r) throw new Error(`no release in ${repo}`);
  const assets = {};
  for (const a of r.assets) assets[a.name] = a.browser_download_url;
  return {tag: r.tag_name, assets};
}

// Janus.download options: the checksum only for a known (pinned) file.
const dlOpts = m => (m.sha256 ? {sha256: m.sha256, label: m.label} : {label: m.label});
// --------------------------------------------------------------------------

// The mod to use: MOD, or the newest HKMultiplayer release (its Windows
// package HKMultiplayer-<version>.zip; all its releases are pre-releases).
function modSpec(ctx) {
  if (ctx.options.modVersion !== "latest") return MOD;
  const v = cachedLatest(ctx, "hkmultiplayer", () => {
    const r = githubNewest("Yesid-Robayo/HKMultiplayerMOD");
    const name = Object.keys(r.assets).find(n => /^HKMultiplayer-[0-9.]+\.zip$/.test(n));
    if (!name) throw new Error(`no Windows package in ${r.tag}`);
    return {version: name.slice(14, -4), url: r.assets[name]};
  });
  if (!v || v.version === MOD.version) return MOD;
  return {version: v.version, url: v.url, sha256: null,
          label: `HKMultiplayer ${v.version}`, dir: `HKMultiplayer-${v.version}`};
}

// The installed game's version: the highest "1.x.y[.z]" literal in
// Assembly-CSharp.dll (UTF-16 in the #US heap; the save-upgrade code also
// lists older versions).
function installedVersion(ctx) {
  const dll = `${ctx.installDir}/${MANAGED}/Assembly-CSharp.dll`;
  const r = Janus.run(["sh", "-c", 'strings -el "$1" | grep -E "^1\\.[0-9]+\\.[0-9]+(\\.[0-9]+)?$" | sort -V | tail -1', "sh", dll]);
  return r.stdout.trim() || null;
}

// Download + unpack once; returns the package's files/<Managed> dir.
function fetchMod(ctx, mod) {
  const dir = `${modsDir(ctx)}/${mod.dir}`;
  if (!Janus.exists(`${dir}/.complete`)) {
    if (Janus.exists(dir)) Janus.remove(dir);
    const zip = Janus.download(mod.url, `${dir}.zip`, dlOpts(mod));
    Janus.extract(zip, dir);
    Janus.remove(zip);
    Janus.writeFile(`${dir}/.complete`, mod.url + "\n");
    Janus.log(`downloaded ${mod.label}`);
  }
  const src = Janus.glob(`${dir}/*/files/${MANAGED}`)[0];
  if (!src || !Janus.exists(`${src}/Mods/HKMultiplayer/HKMultiplayer.dll`))
    Janus.error(`${mod.label}: unexpected package layout (no files/${MANAGED}/Mods/HKMultiplayer).`);
  return src;
}

Game.onMirrorReady = function (ctx) {
  if (!needsApi(ctx)) return;
  const mod = modSpec(ctx);
  const v = installedVersion(ctx);
  if (mod === MOD && v !== GAME_VERSION && !ctx.options.coop) {
    // Only the bigger text wanted it: not worth stopping the game for.
    Janus.log(`Hollow Knight ${v || "?"} is not ${GAME_VERSION}: no Modding API, so no bigger text`);
    return;
  }
  if (mod === MOD && v !== GAME_VERSION)
    Janus.error(
      `HKMultiplayer ${MOD.version} needs Hollow Knight ${GAME_VERSION}, but ` +
      `version ${v || "unknown"} is installed.\n\nIn Steam: Hollow Knight → ` +
      "Properties → Betas → \"None\" (the current version), wait for the " +
      "update, then launch again. Or turn the \"Multiplayer mod\" option off " +
      "to play without it.");
  const src = fetchMod(ctx, mod);
  const managed = `${ctx.gameDir}/${MANAGED}`;
  // Real copies (mirrorCopyInstead), so overwriting never touches the install.
  for (const f of Janus.glob(`${src}/*`)) {
    const name = f.split("/").pop();
    if (/\.xml$/i.test(name)) continue;          // API docs
    if (name === "Mods") continue;
    Janus.copy(f, `${managed}/${name}`);
  }
  if (ctx.options.coop)
    Janus.copy(`${src}/Mods/HKMultiplayer`, `${managed}/Mods/HKMultiplayer`);
  if (textScale(ctx) > 1) {
    Janus.deployPayload(`${managed}/Mods`);
  }
};

const DATA_REL = "drive_c/users/steamuser/AppData/LocalLow/Team Cherry/Hollow Knight";
const dataDir = ctx => `${ctx.winePrefix}/${DATA_REL}`;

function seedSave(ctx) {
  const mode = ctx.options.importSave;
  if (!(mode === "all" || (mode === "first" && ctx.profile.owner))) return;
  const dst = dataDir(ctx);
  if (Janus.glob(`${dst}/user*.dat`).length) return;
  const src = `${ctx.installDir}/../../compatdata/${ctx.appid}/pfx/${DATA_REL}`;
  const saves = Janus.glob(`${src}/user[1-4].dat`);
  if (src === dst || !saves.length) { Janus.log("no real save found; starting fresh"); return; }
  Janus.mkdir(dst);
  for (const f of saves) Janus.copy(f, `${dst}/${f.split("/").pop()}`);
  Janus.log(`saves ${src} -> ${dst}`);
}

// HKMultiplayer's settings (Modding API global settings in persistentDataPath:
// <Mod type name>.GlobalSettings.json).
function modSettings(ctx) {
  const f = `${dataDir(ctx)}/HKMultiplayerMod.GlobalSettings.json`;
  let s = {};
  if (Janus.exists(f)) {
    try { s = Janus.readJson(f); } catch (e) { s = {}; }
  }
  s.PlayerName = ctx.profile.name.slice(0, 20) || "Player";
  if (!s.LastAddress) s.LastAddress = "127.0.0.1";
  if (!s.Port) s.Port = 26950;
  if (s.SteamAccess === undefined) s.SteamAccess = 0;   // Steam friends may join
  // The mod is pinned here (every local player must run the same version);
  // its "new version" button would only lead to a manual install.
  s.CheckForUpdates = false;
  Janus.mkdir(dataDir(ctx));
  Janus.writeJson(f, s);
}

// Unity's resolution memory (HKCU\Software\Team Cherry\Hollow Knight).
const REG_KEY = "[Software\\\\Team Cherry\\\\Hollow Knight]";
function setUnityResolution(ctx) {
  const reg = `${ctx.winePrefix}/user.reg`;
  if (!Janus.exists(reg) || !ctx.width || !ctx.height) return;
  // Unity PlayerPrefs (DWORD ints; floats are hex(4) doubles). The first
  // run's overscan and brightness screens are skipped (their defaults kept).
  const firstRun = {
    "VidOSSet_h392329728": 1,
    "VidOSValue_h2042059497": 0.0,
    "VidBrightSet_h723137598": 1,
    "VidBrightValue_h1514527511": 20.0,
  };
  const vals = {
    "Screenmanager Resolution Width_h182942802": ctx.width,
    "Screenmanager Resolution Height_h2627697771": ctx.height,
    "Screenmanager Fullscreen mode_h3630240806": 3,          // windowed
    "Screenmanager Resolution Use Native_h1405027254": 0,
  };
  const dword = v => "dword:" + (v >>> 0).toString(16).padStart(8, "0");
  const dbl = v => {
    const b = new Uint8Array(new Float64Array([v]).buffer);
    return "hex(4):" + Array.from(b, x => x.toString(16).padStart(2, "0")).join(",");
  };
  const enc = (name, v) => /Value_/.test(name) ? dbl(v) : dword(v);
  const lines = Janus.readFile(reg).split("\n");
  let start = lines.findIndex(l => l.startsWith(REG_KEY));
  if (start < 0) {
    lines.push("", `${REG_KEY} 0`);
    start = lines.length - 1;
  }
  let end = start + 1;
  while (end < lines.length && !lines[end].startsWith("[")) end++;
  const all = Object.entries(vals).map(([n, v]) => [n, v, true])
    .concat(Object.entries(firstRun).map(([n, v]) => [n, v, false]));
  for (const [name, v, force] of all) {
    const line = `"${name}"=${enc(name, v)}`;
    const i = lines.slice(start, end).findIndex(l => l.startsWith(`"${name}"=`));
    if (i >= 0) { if (force) lines[start + i] = line; }
    else { lines.splice(end - (lines[end - 1] === "" ? 1 : 0), 0, line); end++; }
  }
  Janus.writeFile(reg, lines.join("\n"));
}

Game.play = function (ctx) {
  if (!ctx.winePrefix) Janus.error("Hollow Knight: no Wine prefix (expected a Proton launch).");
  seedSave(ctx);
  if (ctx.options.coop) modSettings(ctx);
  setUnityResolution(ctx);
  // No gamescope WSI layer. Through it, an instance froze within minutes in
  // every 2-player session (mod on or off): Unity 6's main thread waits on
  // the swapchain's frame-latency object (GfxDeviceD3D11::
  // WaitForLastPresentationAndGetTimestamp, UnityPlayer.pdb) and a present
  // never completes. Presenting through gamescope's Xwayland instead: none.
  ctx.env.ENABLE_GAMESCOPE_WSI = "0";
  ctx.env.JANUS_TEXT_SCALE = String(textScale(ctx));
  if (ctx.width && ctx.height)
    ctx.gameArgs.push("-screen-fullscreen", "0",
                      "-screen-width", String(ctx.width),
                      "-screen-height", String(ctx.height));
};

// Profile menus: the coop worlds this profile hosts (as player 1), newest
// first, with playtime and area, so players can tell which profile to put in
// seat 1; then its own save slots.
const hours = sec => sec >= 3600 ? `${Math.floor(sec / 3600)} h ${Math.floor(sec % 3600 / 60)} min`
                                 : `${Math.max(1, Math.round(sec / 60))} min`;
const area = a => (a || "").toLowerCase().split("_").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
Game.profileInfo = function (ctx) {
  if (ctx.saves !== "own") return null;
  const data = `${ctx.saveRoot}/compatdata/pfx/${DATA_REL}`;
  const slots = Janus.glob(`${data}/user[1-4].dat`).length;
  const worlds = Janus.glob(`${data}/HKMultiplayer/Mundos/*/info.json`).map(f => {
    try { return Janus.readJson(f); } catch (e) { return null; }
  }).filter(w => w && w.Name && !w.Lost);
  worlds.sort((x, y) => String(y.LastSaved).localeCompare(String(x.LastSaved)));
  if (!slots && !worlds.length) return null;
  const parts = [];
  if (worlds.length) {
    const w = worlds[0];
    parts.push(`World "${w.Name}" (${hours(w.PlayTime || 0)}${w.Area ? ", " + area(w.Area) : ""})` +
               (worlds.length > 1 ? ` +${worlds.length - 1}` : ""));
  }
  if (slots) parts.push(`${slots} solo slot${slots > 1 ? "s" : ""}`);
  return parts.join(" · ");
};

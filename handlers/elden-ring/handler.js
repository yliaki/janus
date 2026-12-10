// ELDEN RING — Windows build under Proton. Co-op from Seamless Co-op (ERSC,
// by Yui; github.com/yuiamoroll/EldenRingSeamlessCoopRelease, the release
// mirror of Nexus mod 510): up to 6 players travel the Lands Between
// together for the whole game, no summon signs or Fingers, bosses and
// progress shared by the host's world.
//
// How it runs: ersc_launcher.exe (from the mod) starts eldenring.exe without
// EasyAntiCheat and injects SeamlessCoop/ersc.dll. The mod's sessions are
// Steam lobbies + ISteamNetworkingMessages, which Goldberg (gbe_fork) gives
// every instance on loopback LAN: each player is a different "Steam user"
// (their Janus profile's Steam ID), so the mod's "everyone needs their own
// copy" holds. Everyone gets the same session password (cooppassword).
// Saves are the mod's own .co2 files, per profile in its own prefix
// (AppData/Roaming/EldenRing/<steamid64>/ER0000.co2), never the real ones.
//
// Joining (the mod's own flow, after the tutorial area: the multiplayer
// items work from the first Site of Grace, "The First Step", on): the host
// uses Tiny Great Pot (Items, it's in every character's inventory), the
// others Effigy of the Martyr. Separating Mist leaves.
//
// Picture: Elden Ring only draws 16:9 and puts black bars around anything
// else, and it only takes resolutions from its own list. Each instance gets
// its own copy of eldenring.exe (mirrorCopyInstead) with two patches, the
// same bytes the community's aspect fixes patch (SUWSF, er-patcher): the
// list's 1920x1080 entry becomes the tile's size, the letterbox branch is
// skipped and the vignette (made for 16:9; it darkened a wide tile's outer
// thirds) is off. The game then renders the world at the tile's size and
// fills it (Hor+: wider tiles see more). A game update that moves these
// bytes just leaves the black bars (logged). Menus and HUD stay in a 16:9
// area sized by the tile's height, like Elden Ring's own letterboxed picture:
// at 1920x540 text is ~11 px tall. Movies and loading art are stretched.
//
// Janus doesn't ship the mod: the first launch downloads the pinned release
// (sha256-checked) into ~/.local/share/janus/mods/1245620/ and copies it into
// every instance's mirror, never into the Steam install.
Game.appid = 1245620;
Game.minimumJanusVersion = "1.0.3";
Game.name = "ELDEN RING";
Game.maxPlayers = 4;
Game.exeName = "eldenring.exe";
Game.isolation = "full";
Game.borderless = false;
Game.steamInputFilter = false;
Game.goldberg = true;              // a Steam identity per player, lobbies on loopback
Game.goldbergDisableLan = false;   // the mod's sessions are Steam lobbies
Game.mirrorCopyInstead = ["Game/eldenring.exe"];   // patched per tile (see above)
Game.staggerSeconds = 6;
// The character name prompt wants a keyboard (Steam's on-screen keyboard
// doesn't come up under Goldberg): L3+R3 opens Janus's.
Game.oskEnabled = true;
Game.launchMessage =
  "Playing together (Seamless Co-op mod), step by step:\n" +
  "1. Everyone loads a character or creates one (name: L3+R3 opens the " +
  "on-screen keyboard).\n" +
  "2. New characters play the short opening until the first Site of Grace, " +
  "\"The First Step\", outside the starting cave (about 5 minutes; the " +
  "cave's tutorial is optional). Co-op items don't work before that.\n" +
  "3. Player 1 (host): Inventory -> Items -> Tiny Great Pot. That opens " +
  "the session.\n" +
  "4. Everyone else: Inventory -> Items -> Effigy of the Martyr. You " +
  "appear next to the host. The password is already set.\n" +
  "Leaving: Separating Mist.";

const ERSC = {
  version: "2.0.3",
  url: "https://github.com/yuiamoroll/EldenRingSeamlessCoopRelease/releases/download/v2.0.3/_ersc_release_2_0_3.zip",
  sha256: "dd784f4fd1ccfb387e6bc4adf85c6192b4becca47b85414f7275f3a489e773fa",
};
const REPO_API = "https://api.github.com/repos/yuiamoroll/EldenRingSeamlessCoopRelease/releases?per_page=10";
const PASSWORD = "janus";
const SAVE_REL = "drive_c/users/steamuser/AppData/Roaming/EldenRing";

Janus.addOption("coop", {
  label: "Multiplayer mod (Seamless Co-op)",
  description: "Start every game through Seamless Co-op so the players can " +
               "travel together (Tiny Great Pot / Effigy of the Martyr). Off = " +
               "plain ELDEN RING offline, each player alone.",
  type: "bool", default: true});
Game.hostPlayer = Janus.getOption("coop") ? 1 : 0;
Game.hostNote = "Hosts the session (Tiny Great Pot)";
Janus.addOption("fill", {
  label: "Fill the screen",
  description: "Render at each player's screen size, without the black bars " +
               "ELDEN RING puts around anything that isn't 16:9.",
  type: "bool", default: true});
Janus.addOption("enemyScaling", {
  label: "Enemy scaling",
  description: "How much tougher enemies and bosses get per extra player " +
               "(Seamless Co-op's own scaling). \"mod default\" = +35 % enemy " +
               "and +100 % boss health per player; \"none\" = like solo.",
  type: "choice", choices: ["mod default", "half", "none"], default: "mod default"});
Janus.addOption("deathDebuffs", {
  label: "Rot Essence on death",
  description: "Seamless Co-op's death penalty: a debuff when you die, cured " +
               "at a Site of Grace.",
  type: "bool", default: true});
Janus.addOption("importSave", {
  label: "Copy my save into",
  description: "Copy your real ELDEN RING save (ER0000.sl2) into a player's " +
               "profile the first time it plays, as its Seamless Co-op save: " +
               "\"first\" = only the Steam account's player, \"all\" = every " +
               "profile, \"none\" = fresh start. Your real save is never written.",
  type: "choice", choices: ["first", "all", "none"], default: "none"});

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
// --------------------------------------------------------------------------

// The release to use: ERSC, or the newest one's zip (its asset name changes
// from release to release: the only .zip).
function erscSpec(ctx) {
  if (ctx.options.modVersion !== "latest") return ERSC;
  const v = cachedLatest(ctx, "ersc", () => {
    const r = Janus.fetchJson(REPO_API).filter(r => !r.draft && !r.prerelease)[0];
    const zip = r && (r.assets || []).find(a => /\.zip$/i.test(a.name));
    if (!zip) throw new Error("no release with a .zip");
    return {version: r.tag_name.replace(/^v/, ""), url: zip.browser_download_url};
  });
  if (!v || v.version === ERSC.version) return ERSC;
  return {version: v.version, url: v.url, sha256: null};
}

function fetchErsc(ctx, spec) {
  const dir = `${modsDir(ctx)}/ersc-${spec.version}`;
  if (Janus.exists(`${dir}/.complete`)) return dir;
  if (Janus.exists(dir)) Janus.remove(dir);
  const label = `Seamless Co-op ${spec.version}`;
  const zip = Janus.download(spec.url, `${dir}.zip`,
                             spec.sha256 ? {sha256: spec.sha256, label} : {label});
  Janus.extract(zip, dir);
  Janus.remove(zip);
  if (!Janus.exists(`${dir}/ersc_launcher.exe`) || !Janus.exists(`${dir}/SeamlessCoop/ersc.dll`))
    Janus.error(`Seamless Co-op ${spec.version}: unexpected package layout ` +
                "(no ersc_launcher.exe / SeamlessCoop/ersc.dll).");
  Janus.writeFile(`${dir}/.complete`, spec.url + "\n");
  Janus.log(`downloaded ${label}`);
  return dir;
}

// ersc_settings.ini: Janus's password for everyone, no invaders (they would
// be the other players' own games), the logos skipped, the options above.
function erscSettings(ctx, ini) {
  const set = (sec, k, v) => Janus.iniSet(ini, sec, k, String(v));
  set("PASSWORD", "cooppassword", PASSWORD);
  set("GAMEPLAY", "allow_invaders", 0);
  set("GAMEPLAY", "skip_splash_screens", 1);
  set("GAMEPLAY", "death_debuffs", ctx.options.deathDebuffs ? 1 : 0);
  set("SAVE", "save_file_extension", "co2");
  const scale = {"mod default": 1, half: 0.5, none: 0}[ctx.options.enemyScaling];
  const defaults = {enemy_health_scaling: 35, enemy_posture_scaling: 15,
                    boss_health_scaling: 100, boss_posture_scaling: 20};
  for (const [k, v] of Object.entries(defaults))
    set("SCALING", k, Math.round(v * (scale === undefined ? 1 : scale)));
}

// --- The picture: fill the tile ----------------------------------------------
// Byte patterns (with their surroundings, so each is unique), as found in the
// 1.16 game (build 25827938): the resolution list's 1920x1080 entry, and the
// branch that letterboxes a non-16:9 window.
const RES_1080 = "b103000080070000380400000008";      // ..945, 1920, 1080, 2048..
const LETTERBOX = "85c0744f458b94cce4030000";
const LETTERBOX_OFF = "85c0eb4f458b94cce4030000";       // jz -> jmp
// The vignette (darkened sides), made for 16:9: in a wide tile it turns the
// outer thirds dark. mulss xmm8,xmm2 -> subss xmm0,xmm0 + nop (SUWSF's patch).
const VIGNETTE = "450f59c24c8d9c24a000";
const VIGNETTE_OFF = "0f5cc0904c8d9c24a000";
const le32 = n => [0, 8, 16, 24].map(s => ((n >>> s) & 0xff).toString(16).padStart(2, "0")).join("");

function wantsPatch(ctx) {
  return ctx.options.fill && ctx.width > 0 && ctx.height > 0 &&
         ctx.width * 9 !== ctx.height * 16;
}

function patchExe(ctx) {
  const exe = `${ctx.gameDir}/Game/eldenring.exe`;
  const res = RES_1080.slice(0, 4) + "0000" + le32(ctx.width) + le32(ctx.height) + RES_1080.slice(24);
  const n1 = Janus.binaryPatch(exe, RES_1080, res);
  const n2 = Janus.binaryPatch(exe, LETTERBOX, LETTERBOX_OFF);
  if (Janus.binaryPatch(exe, VIGNETTE, VIGNETTE_OFF) !== 1)
    Janus.log(`P${ctx.instance}: vignette patch didn't apply (game update?)`);
  if (n1 !== 1 || n2 !== 1)
    Janus.log(`P${ctx.instance}: picture patch didn't apply (resolution ${n1}, letterbox ` +
              `${n2}): a game update moved it; the picture keeps its black bars`);
  else
    Janus.log(`P${ctx.instance}: eldenring.exe renders ${ctx.width}x${ctx.height}, no black bars`);
  return n1 === 1;
}

// Instance -> its exe was patched (hooks share this script's globals; ctx
// fields other than env/gameArgs don't carry over to the next hook).
const PATCHED = {};

// DLC: gbe_fork reports every DLC as owned unless told otherwise, and the
// game then says "New downloadable content has been installed... return to
// the title menu" after every title screen, forever, when the DLC's files
// aren't there. Only DLC whose depots Steam installed (they carry a
// "dlcappid" in the app manifest: Shadow of the Erdtree) is reported.
function installedDlcs(ctx) {
  const acf = `${ctx.installDir}/../../appmanifest_${ctx.appid}.acf`;
  if (!Janus.exists(acf)) return [];
  const ids = new Set();
  for (const m of Janus.readFile(acf).matchAll(/"dlcappid"\s+"(\d+)"/g)) ids.add(m[1]);
  return [...ids];
}

function goldbergDlcs(ctx) {
  const dlcs = installedDlcs(ctx);
  const ini = "[app::dlcs]\nunlock_all=0\n" + dlcs.map(id => `${id}=DLC ${id}\n`).join("");
  // Next to the replaced steam_api64.dll, and under GseAppPath (debug build).
  for (const d of ["Game/steam_settings", "_janus_gbe_logs/steam_settings"])
    Janus.writeFile(`${ctx.gameDir}/${d}/configs.app.ini`, ini);
  Janus.log(`Goldberg DLCs: ${dlcs.length ? dlcs.join(", ") : "none installed"}`);
}

Game.onMirrorReady = function (ctx) {
  goldbergDlcs(ctx);
  PATCHED[ctx.instance] = wantsPatch(ctx) && patchExe(ctx);
  if (!ctx.options.coop) return;
  const dir = fetchErsc(ctx, erscSpec(ctx));
  Janus.copy(`${dir}/ersc_launcher.exe`, `${ctx.gameDir}/Game/ersc_launcher.exe`);
  Janus.copy(`${dir}/SeamlessCoop`, `${ctx.gameDir}/Game/SeamlessCoop`);
  erscSettings(ctx, `${ctx.gameDir}/Game/SeamlessCoop/ersc_settings.ini`);
  // The launcher finds eldenring.exe and "SeamlessCoop//ersc.dll" relative
  // to the working directory, and Janus starts games in the mirror's root:
  // a batch file changes to Game\ first (Proton waits for the whole Wine
  // session, so the launcher exiting after the injection is fine).
  Janus.writeFile(`${ctx.gameDir}/janus_ersc.bat`,
                  "@echo off\r\ncd /d \"%~dp0Game\"\r\nersc_launcher.exe\r\n");
  Janus.run(["chmod", "+x", `${ctx.gameDir}/janus_ersc.bat`]);   // Janus runs only executables
};

Game.buildCommand = function (ctx) {
  // Seamless Co-op's launcher starts eldenring.exe (no EasyAntiCheat) and
  // injects the mod; without the mod, eldenring.exe itself (offline).
  if (ctx.options.coop) return [`${ctx.gameDir}/janus_ersc.bat`];
  return [`${ctx.gameDir}/Game/eldenring.exe`];
};

// --- Saves -------------------------------------------------------------------
const saveDir = ctx => `${ctx.winePrefix}/${SAVE_REL}/${ctx.profile.steamId}`;

// The real save of the Steam account (any of its prefixes' EldenRing/<id>/).
function realSave(ctx) {
  const pfx = `${ctx.installDir}/../../compatdata/${ctx.appid}/pfx/${SAVE_REL}`;
  const found = Janus.glob(`${pfx}/*/ER0000.sl2`);
  return found.length ? found[0] : null;
}

function importSave(ctx) {
  const mode = ctx.options.importSave;
  if (!(mode === "all" || (mode === "first" && ctx.profile.owner))) return;
  const dst = `${saveDir(ctx)}/ER0000.co2`;
  if (Janus.exists(dst)) return;
  const src = realSave(ctx);
  if (!src || src.startsWith(ctx.winePrefix)) { Janus.log("no real save to copy"); return; }
  Janus.mkdir(saveDir(ctx));
  Janus.copy(src, dst);
  Janus.log(`save ${src} -> ${dst}`);
}

// GraphicsConfig.xml: windowed at the tile's size. The game writes the whole
// file the first time it runs; a missing file is started with the keys that
// matter (the game fills in the rest).
function graphicsConfig(ctx) {
  const f = `${ctx.winePrefix}/${SAVE_REL}/GraphicsConfig.xml`;
  let x = Janus.exists(f) ? Janus.readFile(f) :
    '<?xml version="1.0" encoding="UTF-16"?>\n<CS_GRAPHICS_CONFIG>\n<Config>\n</Config>\n</CS_GRAPHICS_CONFIG>\n';
  // The patched list has the tile size in place of 1920x1080; unpatched, a
  // 16:9 size that fits the tile.
  let w = ctx.width, h = ctx.height;
  if (!PATCHED[ctx.instance] && !(w * 9 === h * 16)) {
    w = Math.min(w, Math.floor(h * 16 / 9));
    h = Math.floor(w * 9 / 16);
  }
  const set = (k, v) => {
    const re = new RegExp(`<${k}>[^<]*</${k}>`);
    x = re.test(x) ? x.replace(re, `<${k}>${v}</${k}>`)
                   : x.replace("</Config>", `<${k}>${v}</${k}>\n</Config>`);
  };
  set("ScreenMode", "WINDOW");
  set("Resolution-WindowScreenWidth", w);
  set("Resolution-WindowScreenHeight", h);
  set("Resolution-FullScreenWidth", w);
  set("Resolution-FullScreenHeight", h);
  set("Auto-detectBestRenderingSettings", "OFF");
  Janus.mkdir(`${ctx.winePrefix}/${SAVE_REL}`);
  Janus.writeFile(f, x);
}

Game.play = function (ctx) {
  if (!ctx.winePrefix) Janus.error("ELDEN RING: no Wine prefix (expected a Proton launch).");
  if (ctx.width && ctx.height) graphicsConfig(ctx);
  importSave(ctx);
  // eldenring.exe started by hand (not through Steam) wants its app id.
  const appidTxt = `${ctx.gameDir}/Game/steam_appid.txt`;
  if (!Janus.exists(appidTxt)) Janus.writeFile(appidTxt, `${ctx.appid}\n`);
};

// Profile menus: which saves this profile has (Seamless Co-op / solo).
Game.profileInfo = function (ctx) {
  if (ctx.saves !== "own") return null;
  const d = `${ctx.saveRoot}/compatdata/pfx/${SAVE_REL}/${ctx.profile.steamId}`;
  const coop = Janus.exists(`${d}/ER0000.co2`), solo = Janus.exists(`${d}/ER0000.sl2`);
  if (!coop && !solo) return null;
  const played = (ctx.defaultText.split(" · ").find(p => p.startsWith("played")) || "");
  return [coop ? "Seamless Co-op save" : "", solo ? "solo save" : "", played]
    .filter(Boolean).join(" · ");
};

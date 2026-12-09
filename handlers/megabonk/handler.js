// Megabonk — Unity 2023.2 IL2CPP, **Windows build under Proton**. Co-op from
// BonkSquad (Thunderstore DatInc/BonkSquad): the host runs the enemies,
// every stage's map is aligned with the host's before it starts, shared
// chests/shrines/bosses, revives, squad HUD.
//
// Loader: BonkSquad is a BepInEx 6 IL2CPP plugin; its Thunderstore
// dependency BepInEx/BepInExPack_IL2CPP 6.0.755 (winhttp.dll doorstop +
// CoreCLR) goes next to the exe, loaded with WINEDLLOVERRIDES=winhttp=n,b.
// The native Linux build does NOT work: BepInEx IL2CPP for Linux (be.755
// and be.793) crashes it after "Class::Init signatures have been exhausted,
// using a substitute!" (SIGSEGV). Steam: Megabonk -> Properties ->
// Compatibility -> "Select compatibility tool" -> Proton Stable. The handler
// names the .exe, so Janus refuses the Linux build with that instruction
// (prereqs.build_problem).
//
// BepInEx turns the game's IL2CPP code into interop assemblies on its first
// run (Cpp2IL + Il2CppInterop, ~1 min, downloads Unity's base libraries from
// unity.bepinex.dev). They are kept per profile inside its prefix
// (IL2CPPInteropAssembliesPath = C:\janus-bepinex-interop), so only a
// profile's first launch waits; the mirror itself is rebuilt every launch.
//
// Joining: BonkSquad's "Direct" mode (UDP), no Steam. See bonkSquadConfig().
// Goldberg gives each instance a Steam identity and the mirror.
// ENABLE_GAMESCOPE_WSI=0: through gamescope's WSI layer both instances froze
// within a minute (same Unity hang as Hollow Knight).
//
// Validated 2026-12-07 (headless gamescope, fake pads, 2 x 1920x540): BepInEx
// + BonkSquad 0.2.13 load in both, each pad drives only its own game, player
// 2 auto-joins player 1 over UDP and both are listed in the co-op panel.
// 2026-12-09 (desktop gamescope, fake pads): the co-op panel IS pad-driven
// (d-pad moves the game's selection marker into it, A presses): P2 Ready,
// P1 Choose map -> Forest -> Confirm, and both played one run (each sees the
// other's squad card, shared level-up). The mouse also works (libei).
//
// Janus doesn't ship the mod or BepInEx: the first launch downloads the
// pinned versions (sha256-checked) into ~/.local/share/janus/mods/3405340/
// and copies them into every instance's mirror, never into the Steam install.
Game.appid = 3405340;
Game.minimumJanusVersion = "1.0.2";
Game.name = "Megabonk";
Game.maxPlayers = 4;
Game.exeName = "Megabonk.exe";
Game.isolation = "full";
Game.borderless = false;
Game.steamInputFilter = false;
Game.goldberg = true;              // mirror + a Steam identity per player
Game.goldbergDisableLan = true;    // Direct (UDP) mode, nothing to discover
Game.launchMessage =
  "Multiplayer comes from the BonkSquad mod; the players connect by " +
  "themselves a few seconds after the main menu appears (each player's " +
  "first launch prepares the mod loader for about a minute).\n\n" +
  "Everyone: Play and pick a character. In the co-op panel on the right " +
  "(reach it with the d-pad, A presses): the others press Ready, then " +
  "player 1 presses Choose map, picks a map and Confirm.";

const MODS = {
  bepinex: {
    url: "https://thunderstore.io/package/download/BepInEx/BepInExPack_IL2CPP/6.0.755/",
    sha256: "a3ec977c7760c6045b742a9bf3e59c7b11baa80b023f402ebdbff07bad6b0d96",
    label: "BepInExPack IL2CPP 6.0.755",
    dir: "BepInExPack_IL2CPP-6.0.755",
  },
  bonksquad: {
    url: "https://thunderstore.io/package/download/DatInc/BonkSquad/0.2.13/",
    sha256: "956373143a905288f3fbd938161fc9702da84239f63db62232d1a7c890005da2",
    label: "BonkSquad 0.2.13",
    dir: "BonkSquad-0.2.13",
  },
};
const PORT = 27215;                 // BonkSquad's Direct host port (ours)
const INTEROP_WIN = "C:\\janus-bepinex-interop";

Janus.addOption("coop", {
  label: "Multiplayer mod (BonkSquad)",
  description: "Load BonkSquad and connect everyone to player 1's game. " +
               "Off = plain Megabonk, each player alone.",
  type: "bool", default: true});
Game.hostPlayer = Janus.getOption("coop") ? 1 : 0;
Game.hostNote = "Hosts the run and picks the map";

const modsDir = ctx => ctx.profilesDir.replace(/\/profiles\/?$/, "") + `/mods/${ctx.appid}`;

// --- UI scale ----------------------------------------------------------------
// Megabonk has no UI size setting: in a half or quarter screen its menus and
// HUD come out half size (~10 px text). Janus's native UI fit for IL2CPP
// games (src/il2cpp_uiscale, payload/uiscale/janus_uiscale.dll) grows every
// uGUI canvas up to the factor, as far as each stays on screen; a tiny
// BepInEx 6 plugin (payload/uiscale/JanusUiLoader.dll, plugin/) loads it, as
// BepInEx is there anyway for BonkSquad. "auto" = the 1080p size again.
Janus.addOption("uiScale", {
  label: "UI scale",
  description: "Make menus and HUD bigger in small screens (the most each " +
               "menu grows; it stays on screen). \"auto\" = as big as on a " +
               "whole 1080p screen. 1.0 = the game's own size. Needs the " +
               "multiplayer mod's loader (co-op on).",
  type: "choice", choices: ["auto", "1.0", "1.25", "1.5", "1.75", "2.0", "2.5"],
  default: "auto"});

function uiFactor(ctx) {
  if (ctx.options.uiScale !== "auto") return parseFloat(ctx.options.uiScale) || 1;
  if (!ctx.width || !ctx.height) return 1;
  const h = Math.min(ctx.height, ctx.width * 9 / 16);    // the 16:9 area
  return Math.max(1, Math.min(2.5, Math.round(1080 / h * 4) / 4));
}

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

// The packages to use: MODS, or the newest BonkSquad on Thunderstore with
// the BepInExPack_IL2CPP version it depends on.
function modSpecs(ctx) {
  if (ctx.options.modVersion !== "latest") return MODS;
  const v = cachedLatest(ctx, "bonksquad", () => {
    const p = Janus.fetchJson("https://thunderstore.io/api/experimental/package/DatInc/BonkSquad/");
    const dep = (p.latest.dependencies || []).find(d => d.startsWith("BepInEx-BepInExPack_IL2CPP-"));
    if (!dep) throw new Error("BonkSquad no longer depends on BepInExPack_IL2CPP");
    return {bonksquad: p.latest.version_number, bepinex: dep.split("-").pop()};
  });
  if (!v) return MODS;
  const ts = (owner, name, ver) => `https://thunderstore.io/package/download/${owner}/${name}/${ver}/`;
  const bep = `BepInExPack_IL2CPP-${v.bepinex}` === MODS.bepinex.dir ? MODS.bepinex :
    {url: ts("BepInEx", "BepInExPack_IL2CPP", v.bepinex), sha256: null,
     label: `BepInExPack IL2CPP ${v.bepinex}`, dir: `BepInExPack_IL2CPP-${v.bepinex}`};
  const bs = `BonkSquad-${v.bonksquad}` === MODS.bonksquad.dir ? MODS.bonksquad :
    {url: ts("DatInc", "BonkSquad", v.bonksquad), sha256: null,
     label: `BonkSquad ${v.bonksquad}`, dir: `BonkSquad-${v.bonksquad}`};
  return {bepinex: bep, bonksquad: bs};
}

function fetchMods(ctx, mods) {
  const dir = modsDir(ctx);
  for (const m of [mods.bepinex, mods.bonksquad]) {
    if (Janus.exists(`${dir}/${m.dir}/.complete`)) continue;
    if (Janus.exists(`${dir}/${m.dir}`)) Janus.remove(`${dir}/${m.dir}`);
    const zip = Janus.download(m.url, `${dir}/${m.dir}.zip`, dlOpts(m));
    Janus.extract(zip, `${dir}/${m.dir}`);
    Janus.remove(zip);
    Janus.writeFile(`${dir}/${m.dir}/.complete`, m.url + "\n");
    Janus.log(`downloaded ${m.label}`);
  }
}

Game.onMirrorReady = function (ctx) {
  if (!ctx.options.coop) return;
  const mods = modSpecs(ctx);
  fetchMods(ctx, mods);
  const dir = modsDir(ctx), g = ctx.gameDir;
  // The pack's BepInExPack/ = what goes next to Megabonk.exe.
  for (const f of Janus.glob(`${dir}/${mods.bepinex.dir}/BepInExPack/*`))
    Janus.copy(f, `${g}/${f.split("/").pop()}`);
  Janus.copy(`${dir}/${mods.bepinex.dir}/BepInExPack/.doorstop_version`, `${g}/.doorstop_version`);
  Janus.mkdir(`${g}/BepInEx/plugins/BonkSquad`);
  Janus.copy(`${dir}/${mods.bonksquad.dir}/BonkSquad.dll`,
             `${g}/BepInEx/plugins/BonkSquad/BonkSquad.dll`);
  if (uiFactor(ctx) > 1) {
    Janus.deployPayload(`${dir}/payload`);
    Janus.copy(`${dir}/payload/uiscale`, `${g}/BepInEx/plugins/JanusUiScale`);
  }
};

function bepinexConfig(ctx) {
  Janus.mkdir(`${ctx.winePrefix}/drive_c/janus-bepinex-interop`);
  Janus.mkdir(`${ctx.gameDir}/BepInEx/config`);
  Janus.writeFile(`${ctx.gameDir}/BepInEx/config/BepInEx.cfg`,
    "[IL2CPP]\n\n" +
    `IL2CPPInteropAssembliesPath = ${INTEROP_WIN}\n`);
}

// BonkSquad's settings (BepInEx/config/local.BonkSquad.cfg; keys it leaves
// out get their defaults). Direct (UDP) session on loopback: player 1 hosts,
// the others join, AutoConnectDelay seconds after the main menu appears.
// AutoConnect sits in BonkSquad's [Debug] section ("testing aid") but is a
// plain host/join switch.
function bonkSquadConfig(ctx) {
  const host = ctx.instance === 1;
  Janus.writeFile(`${ctx.gameDir}/BepInEx/config/local.BonkSquad.cfg`,
    "[Debug]\n\n" +
    `AutoConnect = ${host ? "host" : "join"}\n` +
    `AutoConnectDelay = ${host ? 8 : 14}\n\n` +
    "[Direct]\n\n" +
    `Port = ${PORT}\n` +
    `JoinAddress = 127.0.0.1:${PORT}\n`);
}

Game.play = function (ctx) {
  if (!ctx.winePrefix) Janus.error("Megabonk: no Wine prefix (expected a Proton launch).");
  if (ctx.options.coop) {
    bepinexConfig(ctx);
    bonkSquadConfig(ctx);
    ctx.env.JANUS_UI_SCALE = String(uiFactor(ctx));
    // The in-game HUD changes all the time (damage numbers, pop-ups): each
    // change re-fitted it, and the UI kept resizing during play. Stable: a
    // canvas never grows again once fitted, it only shrinks if needed.
    ctx.env.JANUS_UI_STABLE = "1";
    const dlls = ctx.env.WINEDLLOVERRIDES;
    ctx.env.WINEDLLOVERRIDES = (dlls ? dlls + ";" : "") + "winhttp=n,b";
  }
  // No gamescope WSI layer: through it both instances froze within a minute
  // (main thread waiting in UnityPlayer, logs stopped), like Hollow Knight's
  // Unity 6 frame-latency wait (NOTES.md). DXVK presents through Xwayland.
  ctx.env.ENABLE_GAMESCOPE_WSI = "0";
  if (ctx.width && ctx.height)
    ctx.gameArgs.push("-screen-fullscreen", "0",
                      "-screen-width", String(ctx.width),
                      "-screen-height", String(ctx.height));
};

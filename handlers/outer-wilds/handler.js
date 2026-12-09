// Outer Wilds — Unity (Mono), Windows build only, under Proton. Co-op from
// Quantum Space Buddies (QSB, github.com/qsb-dev/quantum-space-buddies) on the
// OWML mod loader (github.com/ow-mods/owml): the time loop starts and ends
// for everyone, ship log and discoveries are shared, players see each other.
//
// Networking: QSB's KCP transport (UDP, IP), not Steam: player 1 hosts,
// the others connect to 127.0.0.1 (also pre-set as QSB's default address;
// in my test the empty prompt didn't connect, typing it did). Goldberg only gives the mirror and an
// identity per player. QSB's debug "autoStart" can't be used: it picks host
// vs client by counting game processes in its own Wine session, and every
// Janus instance has its own prefix.
//
// OWML patches the game: its launcher (OWML.Launcher.exe) injects the mod
// loader into Assembly-CSharp.dll (dnpatch), copies its DLLs into Managed/
// and sets boot.config's gc-max-time-slice. The handler runs that launcher
// once per game build, under the Proton's own wine with a scratch prefix
// (console only, no window), on a scratch copy of Managed/; its attempt to
// start the game fails on purpose (an empty OuterWilds.exe). Like the
// official mod manager on Linux it replaces the launcher's System.dll and
// System.Core.dll (Unity's copies, which Mono can't run) with the manager's
// replacements. Every instance's mirror then gets a real copy of the patched
// Managed/ + boot.config, OWML in <mirror>/OWML with QSB and its dependency
// VanillaFix in OWML/Mods, and QSB's own patcher step (its Steamworks.NET
// into Managed/). OWML.Config.json holds Linux paths: OWML prepends "Z:"
// itself under Wine. The Steam install is never written.
//
// Janus doesn't ship any of it: pinned downloads (sha256) into
// ~/.local/share/janus/mods/753640/.
//
// Also: OuterWilds.exe is SteamStub-wrapped (steamStubExes); each player gets
// a game profile named after their Janus profile (setupProfile); no gamescope
// WSI layer (Unity freezes seen in other games).
//
// Joining without typing (payload/JanusQsbJoin, an OWML mod of Janus's own):
// the other players' games fill QSB's connect popup with 127.0.0.1 and
// connect by themselves as soon as the host's KCP port is bound. UI: Janus's
// Prologue: "skipPrologue" (off by default; players can turn it on in
// Janus's game options) gives everyone the launch codes on load
// (JanusQsbJoin: PlayerData.LearnLaunchCodes), no observatory walk.
// Unity UI fit as an OWML mod (payload/JanusUiScale), "auto" by default.
// Validated 2026-12-08 (2 x 1920x540, fake pads): P1 "Open to Multiplayer",
// P2 untouched joined ("Waiting for server to start..."), P1 woke up, both
// in the loop with each other's markers; menus, popups and HUD prompts at
// 2x and on screen (before: cut off at the bottom).
//
// Validated 2026-12-07 (headless gamescope, fake pads, 2 x 1920x540): OWML
// 2.16.3 + QSB 1.5.1 + VanillaFix load in both; player 1 "Open to
// Multiplayer", player 2 "Connect to Multiplayer" with 127.0.0.1 (typed;
// connected over KCP), "Fast-forwarding to match server time", both awake in
// the same loop at the campfire, each sees the other's name marker move live,
// each pad drives only its own player. Not validated: a pad-only Connect
// (the prompt was confirmed with keyboard/mouse), ship log sharing.
Game.appid = 753640;
Game.minimumJanusVersion = "1.0.2";
Game.name = "Outer Wilds";
Game.maxPlayers = 4;
Game.exeName = "OuterWilds.exe";
Game.isolation = "full";
Game.borderless = false;
Game.steamInputFilter = false;
Game.goldberg = true;              // mirror + an identity per player
Game.goldbergDisableLan = true;    // KCP by IP
Game.mirrorCopyInstead = ["OuterWilds_Data/Managed", "OuterWilds_Data/boot.config"];
// SteamStub DRM (.bind section): the wrapped exe hands the launch to the real
// Steam client ("Launch Game with custom arguments" dialog, nothing starts).
Game.steamStubExes = ["OuterWilds.exe"];
Game.oskEnabled = true;            // QSB's connect prompt takes text
Game.launchMessage =
  "Multiplayer comes from the Quantum Space Buddies mod.\n\n" +
  "Player 1 (the host): \"Open to Multiplayer\" on the title screen.\n" +
  "Everyone else: wait at the title screen, your game joins player 1's by " +
  "itself once it is open (or choose \"Connect to Multiplayer\", then Connect: " +
  "the address is filled in).";

const DL = {
  owml: {url: "https://github.com/ow-mods/owml/releases/download/2.16.3/OWML.zip",
         sha256: "6aaffdc7e958fe05f8c096e1eb69a0b6241facadbef624177d7573089b9bd2ed",
         label: "OWML 2.16.3", dir: "OWML-2.16.3"},
  qsb: {url: "https://github.com/qsb-dev/quantum-space-buddies/releases/download/v1.5.1/Raicuparta.QuantumSpaceBuddies.zip",
        sha256: "e433ef2d1a5d0b3b5fa56e30c7fe8f97d5fce1d58861c5f8f40e1aa5be504389",
        label: "Quantum Space Buddies 1.5.1", dir: "QSB-1.5.1",
        mod: "Raicuparta.QuantumSpaceBuddies"},
  vanillafix: {url: "https://github.com/JohnCorby/ow-vanilla-fix/releases/download/v0.18.0/JohnCorby.VanillaFix.zip",
               sha256: "67790566bac639529526ed2cd9f0cfb7f2c9095999fcd0e1886163cbb594dcd4",
               label: "Vanilla Fix 0.18.0", dir: "VanillaFix-0.18.0",
               mod: "JohnCorby.VanillaFix"},
};
// The mod manager's replacement DLLs for running OWML.Launcher.exe on
// Linux (ow-mods/ow-mod-man, GPL-3.0, owmods_core/linux_replacement_dlls).
const MANAGER = "https://raw.githubusercontent.com/ow-mods/ow-mod-man/6aef7ebc880584146cd7fa15fe3a36aa662211bd/owmods_core/linux_replacement_dlls/";
const LINUX_DLLS = {
  "System.dll": "49636283124d77cad96631b219e99933c9fbc6f521d50efc9ecc80073147d9ae",
  "System.Core.dll": "1859548ac9f909fb2f117fb099e22a2981694feec1a8bebac848365e90367fc9",
};
const KCP_PORT = 7777;

Janus.addOption("coop", {
  label: "Multiplayer mod (Quantum Space Buddies)",
  description: "Load OWML and Quantum Space Buddies so the players share one " +
               "solar system. Off = plain Outer Wilds, each player alone.",
  type: "bool", default: true});
Game.hostPlayer = Janus.getOption("coop") ? 1 : 0;
Janus.addOption("autoJoin", {
  label: "Join the host automatically",
  description: "The other players' games connect to player 1's by themselves " +
               "once player 1 has chosen \"Open to Multiplayer\". Off = each " +
               "chooses \"Connect to Multiplayer\" (the address is filled in).",
  type: "bool", default: true});
Game.hostNote = "Opens the loop to multiplayer; it is saved in this profile";
Janus.addOption("skipPrologue", {
  label: "Skip the prologue (launch codes)",
  description: "Players know the ship's launch codes from the start, so the " +
               "group can fly off at once instead of first walking to the " +
               "observatory. Off by default: worth doing once on a first " +
               "play-through. Needs the multiplayer mod (Janus's OWML mod).",
  type: "bool", default: false});

const modsDir = ctx => ctx.profilesDir.replace(/\/profiles\/?$/, "") + `/mods/${ctx.appid}`;
const realHome = ctx => ctx.profilesDir.replace(/\/\.local\/share\/janus\/profiles\/?$/, "");
const MANAGED = "OuterWilds_Data/Managed";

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

// The packages to use: DL, or the newest OWML (GitHub) and the newest QSB and
// Vanilla Fix from the Outer Wilds mod database (what the mod manager uses).
function modSpecs(ctx) {
  if (ctx.options.modVersion !== "latest") return DL;
  const v = cachedLatest(ctx, "qsb", () => {
    const owml = githubNewest("ow-mods/owml");
    if (!owml.assets["OWML.zip"]) throw new Error(`OWML ${owml.tag} has no OWML.zip`);
    const db = Janus.fetchJson("https://ow-mods.github.io/ow-mod-db/database.json");
    const find = u => (db.releases || []).find(m => m.uniqueName === u);
    const q = find(DL.qsb.mod), f = find(DL.vanillafix.mod);
    if (!q || !f) throw new Error("QSB or Vanilla Fix missing from the mod database");
    return {owml: {version: owml.tag.replace(/^v/, ""), url: owml.assets["OWML.zip"]},
            qsb: {version: q.version.replace(/^v/, ""), url: q.downloadUrl},
            vanillafix: {version: f.version.replace(/^v/, ""), url: f.downloadUrl}};
  });
  if (!v) return DL;
  const pick = (key, name) => {
    const dir = `${name}-${v[key].version}`;
    return dir === DL[key].dir ? DL[key] :
      Object.assign({}, DL[key], {url: v[key].url, sha256: null, dir,
                                  label: `${DL[key].label.replace(/ [0-9.]+$/, "")} ${v[key].version}`});
  };
  return {owml: pick("owml", "OWML"), qsb: pick("qsb", "QSB"),
          vanillafix: pick("vanillafix", "VanillaFix")};
}

function fetchAll(ctx, dl) {
  const dir = modsDir(ctx);
  for (const d of Object.values(dl)) {
    if (Janus.exists(`${dir}/${d.dir}/.complete`)) continue;
    if (Janus.exists(`${dir}/${d.dir}`)) Janus.remove(`${dir}/${d.dir}`);
    const zip = Janus.download(d.url, `${dir}/${d.dir}.zip`, dlOpts(d));
    Janus.extract(zip, `${dir}/${d.dir}`);
    Janus.remove(zip);
    Janus.writeFile(`${dir}/${d.dir}/.complete`, d.url + "\n");
    Janus.log(`downloaded ${d.label}`);
  }
  const lin = `${dir}/owml-linux-dlls`;
  for (const [f, sha] of Object.entries(LINUX_DLLS))
    if (!Janus.exists(`${lin}/${f}`))
      Janus.download(MANAGER + f, `${lin}/${f}`, {sha256: sha, label: `OWML launcher fix (${f})`});
}

// A wine binary of an installed Proton (any library), newest name first.
function protonWine(ctx) {
  const roots = [`${ctx.installDir}/..`,
                 `${realHome(ctx)}/.steam/steam/steamapps/common`,
                 `${realHome(ctx)}/.steam/debian-installation/steamapps/common`,
                 `${realHome(ctx)}/.local/share/Steam/steamapps/common`];
  let found = [];
  for (const r of roots) found = found.concat(Janus.glob(`${r}/Proton*/files/bin/wine`));
  if (!found.length)
    Janus.error("Outer Wilds: no Proton found to run OWML's patcher. Install a " +
                "Proton version in Steam (e.g. Proton 11.0) and launch again.");
  found.sort();
  return found.find(p => /Proton 11/.test(p)) || found[found.length - 1];
}

// Patched Managed/ + boot.config for this game build, made once.
function patchedGame(ctx, dl) {
  const dir = modsDir(ctx);
  const asm = `${ctx.installDir}/${MANAGED}/Assembly-CSharp.dll`;
  const key = Janus.run(["sha256sum", asm]).stdout.slice(0, 16);
  const out = `${dir}/patched-${dl.owml.dir}-${key}`;
  if (Janus.exists(`${out}/.complete`)) return out;
  Janus.progress("Patching Outer Wilds for OWML (first launch only)...");
  const work = `${dir}/patch-work`;
  if (Janus.exists(work)) Janus.remove(work);
  Janus.mkdir(`${work}/game/OuterWilds_Data`);
  Janus.copy(`${ctx.installDir}/${MANAGED}`, `${work}/game/${MANAGED}`);
  for (const f of ["boot.config", "globalgamemanagers"])
    Janus.copy(`${ctx.installDir}/OuterWilds_Data/${f}`, `${work}/game/OuterWilds_Data/${f}`);
  Janus.writeFile(`${work}/game/OuterWilds.exe`, "");    // found, but won't start
  Janus.copy(`${dir}/${dl.owml.dir}`, `${work}/OWML`);
  for (const f of Object.keys(LINUX_DLLS))
    Janus.copy(`${dir}/owml-linux-dlls/${f}`, `${work}/OWML/${f}`);
  Janus.writeJson(`${work}/OWML/OWML.Config.json`, {
    gamePath: `${work}/game`, debugMode: false, forceExe: true,
    incrementalGC: true, socketPort: 0, disableVersionPopup: true});
  Janus.mkdir(`${dir}/patch-prefix`);
  const r = Janus.run(["sh", "-c", 'cd "$1" && exec "$2" OWML.Launcher.exe </dev/null',
                       "sh", `${work}/OWML`, protonWine(ctx)],
                      {timeout: 300, env: {WINEPREFIX: `${dir}/patch-prefix`,
                                           WINEDEBUG: "-all", DISPLAY: "",
                                           WAYLAND_DISPLAY: ""}});
  Janus.log("OWML launcher: " + r.stdout.split("\n").filter(Boolean).slice(-6).join(" | "));
  if (!Janus.exists(`${work}/game/${MANAGED}/OWML.ModLoader.dll`) ||
      !/Patching OW assembly/.test(r.stdout))
    Janus.error("Outer Wilds: OWML could not patch the game (see the log).\n\n" +
                r.stdout.slice(-1500) + r.stderr.slice(-800));
  Janus.copy(`${work}/game/${MANAGED}`, `${out}/Managed`);
  Janus.copy(`${work}/game/OuterWilds_Data/boot.config`, `${out}/boot.config`);
  Janus.writeFile(`${out}/.complete`, key + "\n");
  Janus.remove(work);
  return out;
}

// --- UI scale ----------------------------------------------------------------
// Outer Wilds' canvases are laid out for 1080 lines: in a 1920x540 tile the
// menus ran off the bottom, and all text was half size. Janus's Unity UI fit
// (payload/JanusUiScale, src/unity_uiscale built as an OWML mod; BepInEx
// would clash with OWML) grows each canvas up to the factor, as far as it
// stays on screen, and shrinks one that a wide tile cuts off. "auto" = the
// factor that gives back the text size of a 1080p screen: 1 full screen,
// 2 in a half-height or quarter tile. Default 1.0 (the user's choice,
// 2026-12-09).
Janus.addOption("uiScale", {
  label: "UI scale",
  description: "Make menus and HUD bigger in small screens (the most each " +
               "menu grows; it stays on screen). \"auto\" = as big as on a " +
               "whole 1080p screen. 1.0 = the game's own (cut off in a wide " +
               "split screen).",
  type: "choice", choices: ["auto", "1.0", "1.25", "1.5", "1.75", "2.0", "2.5"],
  default: "1.0"});

function uiFactor(ctx) {
  if (ctx.options.uiScale !== "auto") return parseFloat(ctx.options.uiScale) || 1;
  if (!ctx.width || !ctx.height) return 1;
  const h = Math.min(ctx.height, ctx.width * 9 / 16);    // the 16:9 area
  return Math.max(1, Math.min(2.5, Math.round(1080 / h * 4) / 4));
}

// The UI fit also mends a canvas cut off at factor 1 (it may go below 1
// there), so it runs at any factor whenever the tile isn't 16:9.
const wantsUiMod = ctx => uiFactor(ctx) > 1 ||
  (ctx.options.uiScale === "auto" && ctx.width && ctx.height && ctx.width * 9 !== ctx.height * 16);

Game.onMirrorReady = function (ctx) {
  if (!ctx.options.coop && !wantsUiMod(ctx)) return;
  const dl = modSpecs(ctx);
  fetchAll(ctx, dl);
  const dir = modsDir(ctx), g = ctx.gameDir;
  const patched = patchedGame(ctx, dl);
  Janus.copy(`${patched}/Managed`, `${g}/${MANAGED}`);
  Janus.copy(`${patched}/boot.config`, `${g}/OuterWilds_Data/boot.config`);
  // OWML itself (mods, configs, logs) inside the mirror: the game's
  // container sees the mirror, not ~/.local/share/janus/mods.
  Janus.copy(`${dir}/${dl.owml.dir}`, `${g}/OWML`);
  Janus.remove(`${g}/OWML/.complete`);
  Janus.deployPayload(`${dir}/payload`);
  if (wantsUiMod(ctx)) {
    Janus.copy(`${dir}/payload/JanusUiScale`, `${g}/OWML/Mods/Janus.UiScale`);
    Janus.writeJson(`${g}/OWML/Mods/Janus.UiScale/config.json`, {enabled: true, settings: {}});
  }
  const cfg = {gamePath: g, owmlPath: `${g}/OWML/`, debugMode: false,
               forceExe: true, incrementalGC: true, socketPort: 0,
               disableVersionPopup: true};
  Janus.writeJson(`${g}/${MANAGED}/OWML.Config.json`, cfg);
  Janus.writeJson(`${g}/OWML/OWML.Config.json`, cfg);
  if (!ctx.options.coop) return;
  for (const d of [dl.qsb, dl.vanillafix]) {
    Janus.copy(`${dir}/${d.dir}`, `${g}/OWML/Mods/${d.mod}`);
    Janus.remove(`${g}/OWML/Mods/${d.mod}/.complete`);
  }
  // QSB's patcher (QSBPatcher.exe): its Steamworks.NET into Managed/.
  Janus.copy(`${dir}/${dl.qsb.dir}/com.rlabrecque.steamworks.net.dll`,
             `${g}/${MANAGED}/com.rlabrecque.steamworks.net.dll`);
  // QSB: KCP transport to 127.0.0.1, same port everywhere.
  Janus.writeJson(`${g}/OWML/Mods/${DL.qsb.mod}/config.json`, {
    enabled: true,
    settings: {useKcpTransport: true, kcpPort: KCP_PORT, defaultServerIP: "127.0.0.1"}});
  Janus.writeJson(`${g}/OWML/Mods/${DL.vanillafix.mod}/config.json`, {enabled: true, settings: {}});
  // Janus's own OWML mod (payload/JanusQsbJoin): the joining players connect
  // by themselves once the host is open to multiplayer, no address to type.
  Janus.copy(`${dir}/payload/JanusQsbJoin`, `${g}/OWML/Mods/Janus.QsbJoin`);
  Janus.writeJson(`${g}/OWML/Mods/Janus.QsbJoin/config.json`, {enabled: true, settings: {}});
};

const SAVES_REL = "drive_c/users/steamuser/AppData/LocalLow/Mobius Digital/Outer Wilds/SteamSaves";

// The game's own profile (StandaloneProfileManager: QSB's SteamRerouter takes
// the game's Steam side away, so it asks "Enter Profile Name" on a fresh
// prefix). SteamSaves/<name>.owprofile is JSON; one named after the player's
// Janus profile skips the prompt. Saves go to SteamSaves/<name>/.
function setupProfile(ctx) {
  const dst = `${ctx.winePrefix}/${SAVES_REL}`;
  const ok = Janus.glob(`${dst}/*.owprofile`).some(f => Janus.readFile(f).trim().startsWith("{"));
  if (ok) return;
  // Letters, digits and spaces, as typed into the game's own prompt.
  const name = ctx.profile.name.replace(/[^A-Za-z0-9 ]/g, "").trim().slice(0, 16) || "Player";
  Janus.mkdir(dst);
  Janus.writeJson(`${dst}/${name}.owprofile`, {
    profileName: name, lastModifiedTime: new Date().toISOString(),
    brokenSaveData: false, brokenMultSaveData: false, brokenSettingsData: false,
    brokenGfxSettingsData: false, brokenRebindingData: false});
  Janus.log(`new Outer Wilds profile "${name}"`);
}

Game.play = function (ctx) {
  if (!ctx.winePrefix) Janus.error("Outer Wilds: no Wine prefix (expected a Proton launch).");
  ctx.env.JANUS_UI_SCALE = String(uiFactor(ctx));
  if (ctx.options.coop) {
    // JanusQsbJoin (see onMirrorReady); JANUS_INSTANCE_RANK says who hosts.
    ctx.env.JANUS_QSB_ADDRESS = "127.0.0.1";
    ctx.env.JANUS_QSB_PORT = String(KCP_PORT);
    ctx.env.JANUS_QSB_AUTOJOIN = ctx.options.autoJoin ? "1" : "0";
    ctx.env.JANUS_OW_SKIP_PROLOGUE = ctx.options.skipPrologue ? "1" : "0";
  }
  setupProfile(ctx);
  // Unity under gamescope's WSI layer froze in two other games (Hollow
  // Knight, Megabonk): DXVK presents through Xwayland instead.
  ctx.env.ENABLE_GAMESCOPE_WSI = "0";
  if (ctx.width && ctx.height)
    ctx.gameArgs.push("-screen-fullscreen", "0",
                      "-screen-width", String(ctx.width),
                      "-screen-height", String(ctx.height));
};

// Profile menus: the co-op save (QSB's data_mult.owsave; player 1's is the
// one everybody plays) and the solo one: loop count and ship log discoveries.
Game.profileInfo = function (ctx) {
  if (ctx.saves !== "own") return null;
  const dir = `${ctx.saveRoot}/compatdata/pfx/${SAVES_REL}`;
  const prof = Janus.glob(`${dir}/*.owprofile`).find(f => Janus.readFile(f).trim().startsWith("{"));
  if (!prof) return null;
  const base = prof.replace(/\.owprofile$/, "");
  const summary = file => {
    if (!Janus.exists(file)) return null;
    try {
      const d = Janus.readJson(file);
      const facts = Object.values(d.shipLogFactSaves || {}).filter(f => f.revealOrder >= 0).length;
      return `loop ${d.loopCount || 0}, ${facts} discover${facts === 1 ? "y" : "ies"}`;
    } catch (e) { return null; }
  };
  const coop = summary(`${base}/data_mult.owsave`), solo = summary(`${base}/data.owsave`);
  if (!coop && !solo) return null;
  return [coop ? `Co-op: ${coop}` : "", solo ? `solo: ${solo}` : ""].filter(Boolean).join(" · ");
};

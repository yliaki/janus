// Noita — Windows build under Proton. Co-op from Noita Entangled Worlds
// (github.com/IntQuant/noita_entangled_worlds, MIT/Apache-2.0): a true shared
// world (terrain, physics, enemies) for up to 250 players.
//
// How it works: a Lua mod (quant.ew, with the native ewext) runs inside each
// Noita and talks over TCP to a "proxy" (noita_proxy, native Linux build),
// which does the netcode with the other players' proxies. So every instance
// gets its own proxy, started by this handler (Janus.spawn) in CLI mode, no
// window:
//   instance 1: noita_proxy --host 127.0.0.1:5123   (hosts by IP)
//   others:     noita_proxy --lobby 127.0.0.1:5123  (joins it)
// IP on loopback: no Steam involved. Two catches, both handled here:
//  - The CLI proxy always listens for its Noita on 127.0.0.1:21251, so two
//    would collide: payload/ew_port/ew_port.so (preloaded into the proxy only)
//    moves that bind to 21251+instance, and Noita is told the port through
//    NP_NOITA_ADDR, which the mod reads.
//  - The proxy initialises the Steam API if it finds a Steam client (it would
//    show the real account as playing): its HOME is a per-instance dir, so it
//    finds none.
// Goldberg is on only for the per-instance mirror (the mod lives in
// <game>/mods/quant.ew and the proxy writes player sprites into it) and a
// Steam identity per instance.
//
// Janus doesn't ship the mod: the first launch downloads the pinned release
// (sha256-checked) into ~/.local/share/janus/mods/881100/. The mod is
// enabled per player in the profile's own prefix (save00/mod_config.xml,
// save_shared/config.xml: unsafe mods allowed), never in the Steam install.
// Also written there: the window size, gamepad_mode 0 ("Auto-detect" never
// took the pad) and no pause when unfocused.
//
// The picture fills each tile (option "fill", default on): see "Filling the
// tile" below. Validated 2026-12-08 at 2 x 1920x540 and 2 x 960x1080: whole
// tile used, text twice the size of the 16:9 picture's, the player in view;
// P2 pressed New Game before the host and still landed in the host's world.
//
// Validated 2026-12-07 (headless gamescope, fake pads, 2 x 1920x540): both
// proxies connect (peer 0 + 1), "Player count 2" in game, each pad drives
// only its own player, player 2's movement and wand fire (terrain debris)
// show in player 1's tile. The
// first pad press after start can be lost: press again. NOTES.md "Noita".
Game.appid = 881100;
Game.minimumJanusVersion = "1.0.2";
Game.name = "Noita";
// Noita won't make its window less than 360 px tall: with a render scale
// that made the gamescope smaller (40% of a 1920x540 tile = 768x216), its
// 768x360 window was shown cropped, with black bars.
Game.minRenderHeight = 405;      // 360 fits the window, but the title menu ran off the bottom
Game.maxPlayers = 8;
Game.exeName = "noita.exe";
Game.isolation = "full";
Game.borderless = false;
Game.steamInputFilter = false;
Game.goldberg = true;              // mirror + an identity per player
Game.goldbergDisableLan = true;    // the proxies connect by IP
Game.launchMessage =
  "Multiplayer comes from the Entangled Worlds mod: Janus sets it up and " +
  "connects everyone, there is nothing to host or join by hand.\n\n" +
  "Every player, in any order: New Game, then New Game again (game mode). " +
  "You all land in player 1's world (the host) and see each other.\n\n" +
  "The first launch downloads the mod (a few seconds).";

const EW = {
  version: "1.6.8",
  base: "https://github.com/IntQuant/noita_entangled_worlds/releases/download/v1.6.8/",
  mod: {file: "quant.ew.zip",
        sha256: "a8d1a41225d2a9b08f571329d853e48949587dfe4d97545a278a7decd51df0d8"},
  proxy: {file: "noita_proxy-linux.zip",
          sha256: "8387aec3567a9c7f89d7d7c5845b4f4ee17d815d16fb67ddf1ec4af597c6ba81"},
};
const HOST_ADDR = "127.0.0.1:5123";       // the host proxy's peer port
const NOITA_PORT = 21251;                 // the proxy's fixed port for its Noita

Janus.addOption("coop", {
  label: "Multiplayer mod (Entangled Worlds)",
  description: "Start an Entangled Worlds proxy per player and load the mod " +
               "so everyone plays in player 1's world. Off = plain Noita, " +
               "each player alone.",
  type: "bool", default: true});
Game.hostPlayer = Janus.getOption("coop") ? 1 : 0;
Game.hostNote = "Hosts the world: the others join it";

const modsDir = ctx => ctx.profilesDir.replace(/\/profiles\/?$/, "") + `/mods/${ctx.appid}`;
const DATA_REL = "drive_c/users/steamuser/AppData/LocalLow/Nolla_Games_Noita";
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

// The Entangled Worlds release to use: EW, or the newest release's
// quant.ew.zip + noita_proxy-linux.zip.
function ewSpec(ctx) {
  const pinned = {version: EW.version,
                  mod: {url: EW.base + EW.mod.file, sha256: EW.mod.sha256},
                  proxy: {url: EW.base + EW.proxy.file, sha256: EW.proxy.sha256}};
  if (ctx.options.modVersion !== "latest") return pinned;
  const v = cachedLatest(ctx, "entangled-worlds", () => {
    const r = githubNewest("IntQuant/noita_entangled_worlds");
    if (!r.assets[EW.mod.file] || !r.assets[EW.proxy.file])
      throw new Error(`${r.tag} lacks ${EW.mod.file} or ${EW.proxy.file}`);
    return {version: r.tag.replace(/^v/, ""), mod: r.assets[EW.mod.file],
            proxy: r.assets[EW.proxy.file]};
  });
  if (!v || v.version === EW.version) return pinned;
  return {version: v.version, mod: {url: v.mod, sha256: null},
          proxy: {url: v.proxy, sha256: null}};
}
const ewDir = (ctx, ew) => `${modsDir(ctx)}/ew-${ew.version}`;

function fetchEw(ctx, ew) {
  const dir = ewDir(ctx, ew);
  if (Janus.exists(`${dir}/.complete`)) return dir;
  if (Janus.exists(dir)) Janus.remove(dir);
  for (const sub of ["mod", "proxy"]) {
    const a = ew[sub], file = a.url.split("/").pop();
    const zip = Janus.download(a.url, `${dir}/${file}`,
                               dlOpts({sha256: a.sha256, label: `Entangled Worlds ${ew.version} (${file})`}));
    Janus.extract(zip, `${dir}/${sub}`);
    Janus.remove(zip);
  }
  if (!Janus.exists(`${dir}/mod/mod.xml`) || !Janus.exists(`${dir}/proxy/noita_proxy.x86_64`))
    Janus.error(`Entangled Worlds ${ew.version}: unexpected package layout.`);
  Janus.run(["chmod", "+x", `${dir}/proxy/noita_proxy.x86_64`]);
  Janus.writeFile(`${dir}/.complete`, ew.version + "\n");
  Janus.log(`downloaded Entangled Worlds ${ew.version}`);
  return dir;
}

// --- Filling the tile -------------------------------------------------------
// Noita renders at internal_size (1280x720) and shows a 427x242 world view,
// both 16:9: in a 1920x540 tile it drew a 960x540 picture in the middle and
// its pixel-font text came out ~7 px tall. Rendering at the tile's size makes
// the picture fill the tile and lets the GUI pick a bigger pixel-perfect
// scale (text twice as tall); a world view of the tile's shape (magic numbers
// VIRTUAL_RESOLUTION_X/Y, from a tiny mod, mods/janus_view) keeps the player
// in view: the default 427x242 view stretched to the tile's width showed
// only its top half. The view is at least 427x242 in both directions (wide
// tiles see further sideways, tall ones further down), divided by the zoom.
Janus.addOption("fill", {
  label: "Fill the screen",
  description: "Draw Noita at the size of each player's screen, with a view " +
               "of the screen's shape and bigger text. Off = Noita's own 16:9 " +
               "picture in the middle of the screen, with black bars.",
  type: "bool", default: true});
Janus.addOption("zoom", {
  label: "Zoom",
  description: "How much bigger the world is drawn than Noita's own view " +
               "(with \"Fill the screen\"): 1.0 = at least the normal view in " +
               "both directions; more = bigger pixels, less of the world.",
  type: "choice", choices: ["1.0", "1.25", "1.5", "1.75", "2.0"], default: "1.0"});

const VIEW = {w: 427, h: 242};             // Noita's VIRTUAL_RESOLUTION_X/Y
function viewSize(ctx) {
  const zoom = parseFloat(ctx.options.zoom) || 1;
  const s = Math.min(ctx.width / VIEW.w, ctx.height / VIEW.h) * zoom;
  return {w: Math.round(ctx.width / s), h: Math.round(ctx.height / s)};
}
const filling = ctx => ctx.options.fill && ctx.width > 0 && ctx.height > 0;

function installViewMod(ctx) {
  const dir = `${ctx.gameDir}/mods/janus_view`;
  const v = viewSize(ctx);
  Janus.writeFile(`${dir}/mod.xml`,
    '<Mod name="Janus view" description="The world view in the shape of this ' +
    'player\'s split-screen tile (Janus)." request_no_api_restrictions="0" ' +
    'is_game_mode="0" ui_newgame_name="" ></Mod>\n');
  Janus.writeFile(`${dir}/init.lua`,
    'ModMagicNumbersFileAdd("mods/janus_view/files/magic_numbers.xml")\n');
  Janus.writeFile(`${dir}/files/magic_numbers.xml`,
    `<MagicNumbers VIRTUAL_RESOLUTION_X="${v.w}" VIRTUAL_RESOLUTION_Y="${v.h}" ></MagicNumbers>\n`);
  Janus.log(`P${ctx.instance}: world view ${v.w}x${v.h} in ${ctx.width}x${ctx.height}`);
}

Game.onMirrorReady = function (ctx) {
  if (filling(ctx)) installViewMod(ctx);
  if (!ctx.options.coop) return;
  // A real copy: the proxy writes the players' sprites into the mod.
  Janus.copy(`${fetchEw(ctx, ewSpec(ctx))}/mod`, `${ctx.gameDir}/mods/quant.ew`);
};

// Set XML attributes on the root element of a small Noita config file.
function setAttrs(text, root, attrs) {
  for (const [k, v] of Object.entries(attrs)) {
    const re = new RegExp(`(\\s)${k}="[^"]*"`);
    if (re.test(text)) text = text.replace(re, `$1${k}="${v}"`);
    else text = text.replace(`<${root}`, `<${root}\n  ${k}="${v}"`);
  }
  return text;
}

function writeNoitaConfig(ctx) {
  const data = `${ctx.winePrefix}/${DATA_REL}`;
  const cfg = `${data}/save_shared/config.xml`;
  let text = Janus.exists(cfg) ? Janus.readFile(cfg) : "<Config>\n</Config>\n";
  const attrs = {
    fullscreen: 0,
    // "Auto-detect" (-1) never took the pad; 0 = "XInput Controller #1",
    // the only pad in the instance's private /dev.
    gamepad_mode: 0,
    application_pause_when_unfocused: 0,   // split screen: one tile has focus
  };
  if (ctx.width && ctx.height) { attrs.window_w = ctx.width; attrs.window_h = ctx.height; }
  // Render size (see "Filling the tile"); Noita's defaults otherwise.
  const [iw, ih] = filling(ctx) ? [ctx.width, ctx.height] : [1280, 720];
  Object.assign(attrs, {internal_size_w: iw, internal_size_h: ih,
                        backbuffer_width: iw, backbuffer_height: ih});
  if (ctx.options.coop) {
    // Entangled Worlds needs unsafe mods; the proxy's own installer sets these.
    attrs.mods_sandbox_enabled = 0;
    attrs.mods_sandbox_warning_done = 1;
    attrs.single_threaded_loading = 0;
  }
  Janus.mkdir(`${data}/save_shared`);
  Janus.writeFile(cfg, setAttrs(text, "Config", attrs));

  const mods = `${data}/save00/mod_config.xml`;
  let m = Janus.exists(mods) ? Janus.readFile(mods) : "<Mods>\n</Mods>\n";
  m = setMod(m, "janus_view", filling(ctx));
  m = setMod(m, "quant.ew", ctx.options.coop);
  Janus.mkdir(`${data}/save00`);
  Janus.writeFile(mods, m);
}

// Enable/disable a mod in save00/mod_config.xml's text (added if missing).
function setMod(m, name, on) {
  const re = new RegExp(`<Mod\\s+enabled="\\d"\\s+name="${name.replace(".", "\\.")}"`);
  if (re.test(m)) return m.replace(re, `<Mod enabled="${on ? 1 : 0}" name="${name}"`);
  if (!on) return m;
  return m.replace("<Mods>", `<Mods>\n  <Mod enabled="1" name="${name}" settings_fold_open="0" workshop_item_id="0" >\n  </Mod>`);
}

// The proxy's settings: nickname per player (ron; missing fields = defaults).
function proxySettings(ctx, dir) {
  const name = ctx.profile.name.replace(/["\\]/g, "").slice(0, 32) || "Player";
  Janus.writeFile(`${dir}/proxy.ron`, `(app:(nickname:Some("${name}")))`);
}

function startProxy(ctx) {
  const ew = ewDir(ctx, ewSpec(ctx));
  const dir = `${ctx.saveRoot}/entangled-worlds`;     // per profile
  Janus.mkdir(`${dir}/home`);
  proxySettings(ctx, dir);
  const shim = `${modsDir(ctx)}/payload`;
  Janus.deployPayload(shim);
  const port = NOITA_PORT + ctx.instance;
  const role = ctx.instance === 1 ? ["--host", HOST_ADDR] : ["--lobby", HOST_ADDR];
  const pid = Janus.spawn(
    [`${ew}/proxy/noita_proxy.x86_64`, ...role,
     "--exe-path", `${ctx.gameDir}/noita.exe`,
     "--settings-path", `${dir}/proxy.ron`,
     "--save-state-path", `${dir}/save_state`],
    {cwd: dir, env: {
      HOME: `${dir}/home`,                   // no Steam client found: IP only
      LD_PRELOAD: `${shim}/ew_port/ew_port.so`,
      EW_PORT_FROM: String(NOITA_PORT), EW_PORT_TO: String(port)}});
  ctx.env.NP_NOITA_ADDR = `127.0.0.1:${port}`;
  Janus.log(`Entangled Worlds proxy pid ${pid}: ${role.join(" ")}, Noita port ${port}`);
}

Game.play = function (ctx) {
  if (!ctx.winePrefix) Janus.error("Noita: no Wine prefix (expected a Proton launch).");
  writeNoitaConfig(ctx);
  if (ctx.options.coop) startProxy(ctx);
};

// Profile menus: whether this profile has a run saved (as player 1 it is the
// shared world) and how much it has unlocked.
Game.profileInfo = function (ctx) {
  if (ctx.saves !== "own") return null;
  const d = `${ctx.saveRoot}/compatdata/pfx/${DATA_REL}/save00`;
  const run = Janus.exists(`${d}/player.xml`);
  const unlocks = Janus.glob(`${d}/persistent/flags/*`).length;
  if (!run && !unlocks) return null;
  const played = (ctx.defaultText.split(" · ").find(p => p.startsWith("played")) || "");
  return [run ? "Run saved" : "No run saved", unlocks ? `${unlocks} unlock${unlocks === 1 ? "" : "s"}` : "",
          played].filter(Boolean).join(" · ");
};

// No Man's Sky — Windows build under Proton (NMS.exe is SteamStub-wrapped:
// steamStubExes). Real multiplayer between the instances on the CURRENT
// build: Janus replaces the game's online services with local stand-ins.
//
// How: since the 2020 crossplay update NMS's multiplayer is Microsoft
// PlayFab (login, Lobby + Matchmaking, Party for the game traffic), logged
// in with a real Steam ticket. The four PlayFab DLLs in Binaries/ are
// swapped, in each instance's mirror only, for Janus's own
// (src/nms_playfab, payload/playfab): login always succeeds as the
// instance's Goldberg Steam account; lobbies, matchmaking and Party
// networks live in a small broker this handler starts for the session
// (payload/janus_pf_broker.py, Janus.spawn, 127.0.0.1:<random port>), which
// also relays the game packets between the instances. Nothing reaches
// Hello Games or Microsoft (their server notice says "Connecting" forever:
// no online discoveries, bases from others, community events or text/voice
// chat between the players).
//
// Joining is NMS's own: the host plays; everyone else picks JOIN FRIENDS on
// the title screen, the host's session, then a save (or a new game). The
// joiner arrives at its own position in the host's system; players at the
// same place are put in one session by the broker's matchmaking (NMS's
// "Ambient" queues, matched by universe address, version and game mode).
// Only saves of the host's game mode can join.
//
// Input: NMS reads controllers only through Steam Input (it waits for
// SteamInputDeviceConnected_t; gbe_fork lacks it, and the pad did nothing
// under Goldberg), but it plays fully with keyboard and mouse. So each
// player's pad drives a keyboard and mouse inside their own gamescope
// (Game.keyboardMouse, Janus input; GUI sessions only), mapped like NMS's
// own pad layout onto its default keys.
//
// Settings: NMS keeps them in Binaries/SETTINGS of the install (it wrote
// there through the mirror's symlink on the first try). The mirror's
// Binaries/SETTINGS is a link to a folder in the profile's own prefix,
// seeded from the install's (HDR/), so settings persist per player and the
// Steam install is never written. Written before each launch: borderless
// window at the tile size, upscalers at native resolution (sharp picture),
// Multiplayer on (coop) or off.
// Saves: AppData/Roaming/HelloGames/NMS/st_<steamid> in the profile's prefix.
// Game updates: before each session, payload/janus_pf_check.py compares
// NMS.exe's PlayFab imports with the stand-ins' exports (a missing one =
// the game can't start with them: multiplayer off for the session, with a
// warning) and hashes the game's own PlayFab DLLs against TESTED (changed =
// a one-time "untested version" warning). After a session where someone
// joined but no two games ever connected, onStop says so. Each warning
// tells how to report it and how to get the tested build back.
// Debugging: each instance logs its PlayFab calls to drive_c/janus_pf.log in
// its prefix; the broker logs to the session log.
//
// Validated 2026-12-09 (2 x 1920x540, CLI session, libei test input): P1
// loaded a Creative save, P2 joined through JOIN FRIENDS with its own save;
// "Player 3 has entered the system", each sees the other's ship land and
// on-foot marker move live. Not validated: 3-4 players, long sessions,
// in-game key mapping beyond menus and walking.
Game.appid = 275850;
Game.minimumJanusVersion = "1.0.2";
Game.name = "No Man's Sky";
Game.maxPlayers = 4;
Game.exeName = "NMS.exe";
Game.isolation = "full";
Game.borderless = false;
Game.steamInputFilter = false;
Game.goldberg = true;              // a Steam identity per player, offline
Game.goldbergDisableLan = true;
Game.steamStubExes = ["Binaries/NMS.exe"];
Game.mirrorExclude = ["Binaries/SETTINGS"];   // per profile, see above
Game.janusInput = true;
Game.steamInput = false;           // the pad -> keyboard/mouse needs Janus input
Game.staggerSeconds = 8;
Game.launchMessage =
  "Playing together: the host loads a game; then everyone else picks JOIN " +
  "FRIENDS on the title screen, the host's session, and a save of the same " +
  "game mode (or New Game). Joiners arrive in the host's star system and " +
  "can fly to the host. (Online features beyond this PC are off.)\n\n" +
  "Controls (No Man's Sky only takes keyboard and mouse here, so the " +
  "controller is turned into them): left stick walk, right stick look and " +
  "move the cursor, RT fire / click (hold on menu items), LT aim, A jetpack, " +
  "X interact, B melee, Y reload, LB scanner, RB analysis visor, L3 sprint, " +
  "R3 torch, D-pad up quick menu, D-pad down switch weapon mode, View " +
  "inventory, Start pause.";
Game.keyboardMouse = {
  leftStick: "wasd",
  rightStick: "mouse",
  mouseSpeed: 1600,
  buttons: {
    rt: "mouse1",                  // fire / mining beam, hold to select in menus
    lt: "mouse3",                  // aim (zoom)
    a: "space",                    // jump / jetpack
    x: "e",                        // interact
    b: "q",                        // melee
    y: "r",                        // reload
    lb: "c",                       // scanner
    rb: "f",                       // analysis visor
    l3: "Shift_L",                 // sprint
    r3: "t",                       // torch
    back: "Tab",                   // inventory
    start: "Escape",               // pause / options
    up: "x",                       // quick menu
    down: "g",                     // change multi-tool mode
    left: "wheelup",
    right: "wheeldown",
  },
};

const SETTINGS_REL = "drive_c/janus_nms_settings";
// One port per session (a leftover broker of a crashed session keeps its own).
let PF_PORT = 0;
let brokerPid = null;
const PF_DLLS = ["PlayFabCore.Win32.dll", "PlayFabServices.Win32.dll", "PlayFabMultiplayerWin.dll", "PartyWin.dll"];

Janus.addOption("coop", {
  label: "Multiplayer between the players",
  description: "Replace the game's online services (PlayFab) with Janus's " +
               "local stand-ins so the players can join each other on this " +
               "PC (JOIN FRIENDS). Off = each player alone, offline.",
  type: "bool", default: true});

// ---- Will the stand-ins work with this build? ---------------------------------
// The build they were tested with: Steam build 27085133 (depot 275851,
// manifest 8865570872533031603), whose PlayFab DLLs hash to TESTED.
const TESTED_BUILD = "27085133";
const TESTED_MANIFEST = "8865570872533031603";
const TESTED = {
  "PlayFabCore.Win32.dll": "18cec704cef0ff0c253d0936e6916220d56e64c991b49e6c40a2d9fa0add8281",
  "PlayFabServices.Win32.dll": "6d1af11359689cf4087d124533acaa0c5b783f4d450b6aeaba83e69c4e036a54",
  "PlayFabMultiplayerWin.dll": "d83bc8af2511f4c0c312be1cb1939c83f1c96e5101be1e0c2c93f76de6e9a7d8",
  "PartyWin.dll": "037cafb5b3682a4eab8d55a72ed79bbe8d2a73eac524ad65377217ac67b9f222",
};
const HUB = "janus-split-screen.org (No Man's Sky handler page)";
const DOWNGRADE =
  "To play the version this was tested with: open the Steam console " +
  "(steam://open/console in a browser or the Run dialog), enter\n" +
  `    download_depot 275850 275851 ${TESTED_MANIFEST}\n` +
  "and when it's done, copy the downloaded files over the game's folder " +
  "(and set the game to update only when you launch it). Or turn the " +
  "\"Multiplayer between the players\" option off to play alone.";
const modsDir = ctx => ctx.profilesDir.replace(/\/profiles\/?$/, "") + `/mods/${ctx.appid}`;
let coopOk = null;          // per session: null = not checked yet
let pfLogs = [];

function steamBuild(ctx) {
  const acf = `${ctx.installDir}/../../appmanifest_${ctx.appid}.acf`;
  if (!Janus.exists(acf)) return null;
  const m = Janus.readFile(acf).match(/"buildid"\s+"(\d+)"/);
  return m ? m[1] : null;
}

// Once per session: false = the stand-ins can't load with this build.
function checkCoop(ctx, payload) {
  if (coopOk !== null) return coopOk;
  coopOk = true;
  const r = Janus.run(["python3", "-I", `${payload}/janus_pf_check.py`, `${ctx.installDir}/Binaries`, `${payload}/playfab`], {timeout: 60});
  let res = null;
  try { res = JSON.parse(r.stdout); } catch (e) { res = {error: (r.stderr || r.stdout || "no output").trim().slice(0, 300)}; }
  if (res.error) {
    Janus.warn(`No Man's Sky: couldn't check this game version against Janus's multiplayer stand-ins (${res.error}). Trying anyway.`);
    return coopOk;
  }
  const build = steamBuild(ctx);
  const missing = Object.entries(res.missing || {});
  if (missing.length) {
    coopOk = false;
    Janus.warn(
      "No Man's Sky was updated in a way Janus's multiplayer can't handle yet: " +
      "the game now uses PlayFab functions the stand-ins don't have (" +
      missing.map(([d, f]) => `${d}: ${f.slice(0, 4).join(", ")}${f.length > 4 ? "…" : ""}`).join("; ") +
      `). Game build ${build || "?"}; tested with ${TESTED_BUILD}.\n\n` +
      "This session runs WITHOUT multiplayer (each player alone).\n\n" +
      `Please report it on ${HUB}.\n\n` + DOWNGRADE);
    return coopOk;
  }
  const changed = Object.keys(TESTED).filter(d => res.hashes && res.hashes[d] && res.hashes[d] !== TESTED[d]);
  if (changed.length) {
    // Warn once per new set of DLLs (it may well still work).
    const key = changed.map(d => res.hashes[d].slice(0, 8)).join("-");
    const mark = `${modsDir(ctx)}/nms-untested-${key}`;
    if (!Janus.exists(mark)) {
      Janus.warn(
        "No Man's Sky was updated since Janus's multiplayer was tested " +
        `(game build ${build || "?"}, tested with ${TESTED_BUILD}; changed: ${changed.join(", ")}). ` +
        "It will probably still work, so give JOIN FRIENDS a try.\n\n" +
        "If the players can't join each other (the host's session doesn't " +
        "appear, or a joiner never arrives in the host's system), please " +
        `report it on ${HUB}, mentioning the game build.\n\n` + DOWNGRADE +
        "\n\n(This message is shown once for this game version.)");
      Janus.mkdir(modsDir(ctx));
      Janus.writeFile(mark, `build ${build}\n${JSON.stringify(res.hashes)}\n`);
    }
  }
  return coopOk;
}

Game.onMirrorReady = function (ctx) {
  if (!ctx.winePrefix) Janus.error("No Man's Sky: no Wine prefix (expected a Proton launch).");
  const dst = `${ctx.winePrefix}/${SETTINGS_REL}`;
  if (!Janus.exists(dst)) {
    Janus.mkdir(dst);
    if (Janus.exists(`${ctx.installDir}/Binaries/SETTINGS/HDR`))
      Janus.copy(`${ctx.installDir}/Binaries/SETTINGS/HDR`, `${dst}/HDR`);
  }
  if (Janus.exists(`${ctx.gameDir}/Binaries/SETTINGS`)) Janus.remove(`${ctx.gameDir}/Binaries/SETTINGS`);
  Janus.symlink(dst, `${ctx.gameDir}/Binaries/SETTINGS`);
  // PlayFab: Janus's local stand-ins (coop) or the game's own (links).
  const tmp = `${ctx.gameDir}/janus_payload`;
  if (Janus.exists(tmp)) Janus.remove(tmp);
  Janus.deployPayload(tmp);
  const coop = ctx.options.coop && checkCoop(ctx, tmp);
  for (const f of PF_DLLS) {
    const d = `${ctx.gameDir}/Binaries/${f}`;
    if (Janus.exists(d)) Janus.remove(d);
    if (coop) Janus.copy(`${tmp}/playfab/${f}`, d);
    else Janus.symlink(`${ctx.installDir}/Binaries/${f}`, d);
  }
};

// Set <Property name="K" value="..."/> values in an MXML settings file (the
// game writes the full file on its first run; the keys it lacks are left).
function setProps(file, values) {
  if (!Janus.exists(file)) return;
  let x = Janus.readFile(file);
  for (const [k, v] of Object.entries(values))
    x = x.replace(new RegExp(`(<Property name="${k}" value=")[^"]*(")`), `$1${v}$2`);
  Janus.writeFile(file, x);
}

Game.play = function (ctx) {
  const dir = `${ctx.winePrefix}/${SETTINGS_REL}`;
  Janus.run(["chmod", "u+w", `${dir}/TKGRAPHICSSETTINGS.MXML`]);
  if (ctx.width && ctx.height)
    setProps(`${dir}/TKGRAPHICSSETTINGS.MXML`, {
      FullScreen: "false", Borderless: "true",
      ResolutionWidth: ctx.width, ResolutionHeight: ctx.height,
      // NMS picks an upscaler by itself (here FSR 2 "Balanced"): in a
      // 1920x540 tile it rendered at ~1130x320 and looked blurred. It
      // puts its choice back at start (AntiAliasing "TAA" didn't stay),
      // so every upscaler renders at the tile size instead ("NativeAA").
      FFXSR2Quality: "NativeAA", FFXSR4Quality: "NativeAA",
      XESSQuality: "NativeAA", DLSSQuality: "NativeAA",
      ResolutionScale: "1.000000", LowestDynamicResScalingFactor: "1.000000"});
  // Read-only for the session, so NMS keeps these (unlocked again above;
  // graphics changed in game aren't kept).
  Janus.run(["chmod", "a-w", `${dir}/TKGRAPHICSSETTINGS.MXML`]);
  const coop = ctx.options.coop && coopOk !== false;
  setProps(`${dir}/GCUSERSETTINGSDATA.MXML`, {Multiplayer: coop ? "true" : "false"});
  if (coop) {
    const log = `${ctx.winePrefix}/drive_c/janus_pf.log`;
    if (Janus.exists(log)) Janus.remove(log);       // one session's worth
    ctx.env.JANUS_PF_LOG = `Z:${log}`;
    pfLogs.push(log);
    if (!brokerPid) {
      PF_PORT = 47000 + Math.floor(Math.random() * 2000);
      brokerPid = Janus.spawn(["python3", `${ctx.gameDir}/janus_payload/janus_pf_broker.py`, "--port", String(PF_PORT)], {});
      Janus.log(`PlayFab broker pid ${brokerPid} on 127.0.0.1:${PF_PORT}`);
    }
    ctx.env.JANUS_PF_PORT = String(PF_PORT);
  }
};

// After the session: did a join go wrong? A joiner (JoinLobby) whose game
// never saw another player's Party endpoint, or a PROBLEM the stand-ins
// logged, while 2+ players were in. Likely a game update changed how
// sessions are made: say so, with what to do.
Game.onStop = function () {
  const logs = pfLogs.filter(l => Janus.exists(l));
  let joined = false, met = false;
  const problems = [];
  for (const l of logs) {
    const t = Janus.readFile(l);
    if (/PFMultiplayerJoinLobby|PFMultiplayerJoinArrangedLobby/.test(t)) joined = true;
    if (/remote endpoint \d+/.test(t)) met = true;
    for (const m of t.match(/PROBLEM: [^\n]*/g) || []) problems.push(m.replace(/^PROBLEM: /, "").slice(0, 160));
  }
  if (logs.length >= 2 && joined && (!met || problems.length > 3))
    Janus.warn(
      "No Man's Sky: a player tried to join another this session, but " +
      (met ? `the stand-ins logged problems (${problems.slice(0, 3).join("; ")}).`
           : "the games never connected to each other.") +
      "\n\nIf that happened again after a game update, please report it on " +
      `${HUB}. Logs: ${logs.join(", ")}.\n\n` + DOWNGRADE);
  brokerPid = null; coopOk = null; pfLogs = [];
};

// Profile menus: whether this profile has a save (st_<steamid>/save*.hg).
Game.profileInfo = function (ctx) {
  if (ctx.saves !== "own") return null;
  const saves = Janus.glob(`${ctx.saveRoot}/compatdata/pfx/drive_c/users/steamuser/AppData/Roaming/HelloGames/NMS/st_*/save*.hg`);
  if (!saves.length) return null;
  const played = (ctx.defaultText.split(" · ").find(p => p.startsWith("played")) || "");
  return ["Save in progress", played].filter(Boolean).join(" · ");
};

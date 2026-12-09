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
// window at the tile size, Multiplayer on (coop) or off.
// Saves: AppData/Roaming/HelloGames/NMS/st_<steamid> in the profile's prefix.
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
  for (const f of PF_DLLS) {
    const d = `${ctx.gameDir}/Binaries/${f}`;
    if (Janus.exists(d)) Janus.remove(d);
    if (ctx.options.coop) Janus.copy(`${tmp}/playfab/${f}`, d);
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
  if (ctx.width && ctx.height)
    setProps(`${dir}/TKGRAPHICSSETTINGS.MXML`, {
      FullScreen: "false", Borderless: "true",
      ResolutionWidth: ctx.width, ResolutionHeight: ctx.height});
  setProps(`${dir}/GCUSERSETTINGSDATA.MXML`, {Multiplayer: ctx.options.coop ? "true" : "false"});
  if (ctx.options.coop) {
    const log = `${ctx.winePrefix}/drive_c/janus_pf.log`;
    if (Janus.exists(log)) Janus.remove(log);       // one session's worth
    ctx.env.JANUS_PF_LOG = `Z:${log}`;
    if (!brokerPid) {
      PF_PORT = 47000 + Math.floor(Math.random() * 2000);
      brokerPid = Janus.spawn(["python3", `${ctx.gameDir}/janus_payload/janus_pf_broker.py`, "--port", String(PF_PORT)], {});
      Janus.log(`PlayFab broker pid ${brokerPid} on 127.0.0.1:${PF_PORT}`);
    }
    ctx.env.JANUS_PF_PORT = String(PF_PORT);
  }
};

Game.onStop = function () { brokerPid = null; };

// Profile menus: whether this profile has a save (st_<steamid>/save*.hg).
Game.profileInfo = function (ctx) {
  if (ctx.saves !== "own") return null;
  const saves = Janus.glob(`${ctx.saveRoot}/compatdata/pfx/drive_c/users/steamuser/AppData/Roaming/HelloGames/NMS/st_*/save*.hg`);
  if (!saves.length) return null;
  const played = (ctx.defaultText.split(" · ").find(p => p.startsWith("played")) || "");
  return ["Save in progress", played].filter(Boolean).join(" · ");
};

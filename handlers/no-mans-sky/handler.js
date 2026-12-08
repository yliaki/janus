// No Man's Sky — Windows build under Proton (NMS.exe is SteamStub-wrapped:
// steamStubExes). Split screen with each player in their OWN universe,
// offline: there is no shared world.
//
// Why no co-op: NMS's multiplayer is Hello Games' PlayFab backend, logged in
// with a real Steam session ticket per player. Goldberg's (fake) ticket
// can't log in, and several copies on one real Steam account can't join
// each other. Each player would need their own Steam account that owns the
// game (on separate PCs or Steam clients), which Janus can't provide.
// (2026-12-08; the Nucleus Co-op handler only worked with a 2019 build that
// still used Steam's own networking.)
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
// Binaries/SETTINGS is now a link to a folder in the profile's own prefix,
// seeded from the install's (HDR/), so settings persist per player and the
// Steam install is never written. Written before each launch: borderless
// window at the tile size, Multiplayer off (no PlayFab login attempts).
// Saves: AppData/Roaming/HelloGames/NMS/st_<steamid> in the profile's prefix.
//
// Validated 2026-12-08 (Big Picture, 2 x 1920x540, fake pads): both games at
// the title, each pad moved only its own cursor (libei, cursor drawn),
// holding RT on PLAY opened the game mode screen; settings landed in each
// profile's prefix, the install's Binaries/SETTINGS stayed as it was. Not
// validated: in-game key mapping beyond the menus.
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
  "Each player plays their own No Man's Sky (own universe and save): its " +
  "online multiplayer can't work with several copies on one PC.\n\n" +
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
  setProps(`${dir}/GCUSERSETTINGSDATA.MXML`, {Multiplayer: "false"});
};

// Profile menus: whether this profile has a save (st_<steamid>/save*.hg).
Game.profileInfo = function (ctx) {
  if (ctx.saves !== "own") return null;
  const saves = Janus.glob(`${ctx.saveRoot}/compatdata/pfx/drive_c/users/steamuser/AppData/Roaming/HelloGames/NMS/st_*/save*.hg`);
  if (!saves.length) return null;
  const played = (ctx.defaultText.split(" · ").find(p => p.startsWith("played")) || "");
  return ["Save in progress", played].filter(Boolean).join(" · ");
};

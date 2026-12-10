// Supermarket Together — Unity (Mono), Proton (Windows-only build). Mirror
// networking over Steam P2P (FizzySteamworks) with Steam lobbies, so Goldberg
// covers it (same stack as Gamble With Your Friends).
//
// Input: Rewired, keyboard and mouse only (it sees an Xbox pad but has no
// bindings for it, and the menus are mouse-driven). So every player's pad
// drives keyboard and mouse in their own gamescope (Game.keyboardMouse,
// src/host/kbm.py: XTest into that instance's X server, nothing reaches the
// desktop or the other tiles); the game itself gets no pad. Needs Janus input.
// Game bindings (Options -> Customize Controls): WASD move, mouse look, LMB
// main action, RMB secondary, E build, F drop, Space jump, Left Shift sprint,
// Tab builder, mouse wheel menu next/previous, C crouch, Z/X builder tabs,
// P / Escape menu, T chat, 1-8 dances.
//
// Joining (validated 2026-12-09, 2 x 1920x540): the host's store must be
// "Only Friends" or public (New Store: the arrows next to "Private"; a
// private store has no join code, "NO GAME CODE"); it then appears in Join
// Store's list of every other instance (Goldberg LAN friends) and Join
// puts them in it ("New player connected"). The join code also works:
// pause menu "Copy join code to clipboard" in the host, the paste button
// in the joiner (the instances share the clipboard).
// UI: Game.unityUiScale (auto: 2x in half/quarter tiles) — menus and HUD
// readable; the language list on the title screen runs a little off the
// bottom at 1920x540.
Game.appid = 2709570;
Game.minimumJanusVersion = "1.0.3";
Game.name = "Supermarket Together";
Game.maxPlayers = 4;
Game.launchMessage =
  "To play together: player 1 picks New Store, sets \"Private\" to \"Only " +
  "Friends\" (the arrows), types a name (click the field, then View/Back) " +
  "and Create. The others pick Join Store: the store is in the list (the " +
  "refresh button at the bottom left if not), click Join. A Private store " +
  "can't be joined.\n\n" +
  "Supermarket Together only takes keyboard and mouse, so Janus turns each " +
  "controller into its own keyboard and mouse: left stick walks, right stick " +
  "looks around and moves the menu cursor, RT clicks (main action), LT right-" +
  "clicks, A jumps, X builds, Y opens the builder, B drops, LB/RB scroll, " +
  "L3 sprints, R3 crouches, Start opens the menu. New Store needs a " +
  "name: click the name field, then press View/Back to type one.";
Game.janusInput = true;
Game.steamInput = false;          // the controller -> keyboard/mouse needs Janus input
Game.isolation = "full";
Game.borderless = false;
Game.goldberg = true;
Game.goldbergDisableLan = false;  // invites need LAN discovery
Game.goldbergInvites = true;
Game.unityUiScale = true;         // "UI scale" option (BepInEx), auto by default
Game.keyboardMouse = {
  leftStick: "wasd",
  rightStick: "mouse",
  mouseSpeed: 1400,
  buttons: {
    rt: "mouse1",                 // main action
    lt: "mouse3",                 // secondary action
    a: "space",                   // jump
    b: "f",                       // drop item
    x: "e",                       // build
    y: "Tab",                     // open builder
    lb: "wheelup",                // menu previous
    rb: "wheeldown",              // menu next
    l3: "Shift_L",                // sprint
    r3: "c",                      // crouch
    start: "Escape",
    back: "type:Janus Mart",      // a store name (New Store needs one)
    left: "z",                    // builder tab previous
    right: "x",                   // builder tab next
    up: "1",                      // dance
    down: "2",
  },
};

// Unity restores the last window size from the registry over the
// -screen-width/-height arguments: after a two-player session (960x1080) a
// one-player game stayed 960 wide in a 1920x1080 tile. Write the tile size
// there before launch (the prefix isn't running yet).
const REG_KEY = "[Software\\\\DDTNL\\\\Supermarket Together]";
function setUnityResolution(ctx) {
  const reg = `${ctx.winePrefix}/user.reg`;
  if (!ctx.width || !ctx.height || !Janus.exists(reg)) return;
  const vals = {
    "Screenmanager Resolution Width_h182942802": ctx.width,
    "Screenmanager Resolution Height_h2627697771": ctx.height,
    "Screenmanager Resolution Window Width_h2524650974": ctx.width,
    "Screenmanager Resolution Window Height_h1684712807": ctx.height,
    "Screenmanager Fullscreen mode_h3630240806": 3,          // windowed
    "Screenmanager Resolution Use Native_h1405027254": 0,
  };
  const dword = v => "dword:" + (v >>> 0).toString(16).padStart(8, "0");
  const lines = Janus.readFile(reg).split("\n");
  let start = lines.findIndex(l => l.startsWith(REG_KEY));
  if (start < 0) {
    lines.push("", `${REG_KEY} 0`);
    start = lines.length - 1;
  }
  let end = start + 1;
  while (end < lines.length && !lines[end].startsWith("[")) end++;
  for (const [name, v] of Object.entries(vals)) {
    const line = `"${name}"=${dword(v)}`;
    const i = lines.slice(start, end).findIndex(l => l.startsWith(`"${name}"=`));
    if (i >= 0) lines[start + i] = line;
    else { lines.splice(end - (lines[end - 1] === "" ? 1 : 0), 0, line); end++; }
  }
  Janus.writeFile(reg, lines.join("\n"));
  // The game's own Options -> Resolution (Easy Save 3 JSON), which it applies
  // at start over Unity's: x, y = size, z = refresh rate.
  const opts = `${ctx.winePrefix}/drive_c/users/steamuser/AppData/LocalLow/DDTNL/` +
               "Supermarket Together/Settings/GameOptions.es3";
  if (Janus.exists(opts)) {
    try {
      const o = Janus.readJson(opts);
      if (o.Resolution && o.Resolution.value) {
        o.Resolution.value.x = ctx.width;
        o.Resolution.value.y = ctx.height;
        if (o.Fullscreen) o.Fullscreen.value = false;
        Janus.writeJson(opts, o);
      }
    } catch (e) {
      Janus.log(`GameOptions.es3 not changed: ${e.message}`);
    }
  }
}

Game.play = function (ctx) {
  if (ctx.winePrefix) setUnityResolution(ctx);
  // With two or more instances, one of them froze within a couple of
  // minutes (every run): Unity's render thread stuck in DXGI Present, DXVK's
  // present thread stuck in Vulkan, i.e. waiting on gamescope's WSI layer.
  // Presenting through Xwayland instead: no freeze (NOTES.md).
  ctx.env.ENABLE_GAMESCOPE_WSI = "0";
  if (ctx.width && ctx.height)
    ctx.gameArgs.push("-screen-fullscreen", "0",
                      "-screen-width", String(ctx.width),
                      "-screen-height", String(ctx.height));
};

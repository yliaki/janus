// Left 4 Dead 2 — Source engine, native 32-bit. SDL2 comes in via ELF
// NEEDED; controller isolation happens at the evdev layer (NOTES.md).
// Sheet mirrors the tuned GUI config; -w/-h come from the tile in play().
Game.appid = 550;
Game.name = "Left 4 Dead 2";
Game.maxPlayers = 4;
// No -novid: with it Source reports the missing en_US.UTF-8 locale (the
// runtime container has none) as a "SetLocale('en_US.UTF-8') failed" popup
// that stops every instance until OK is clicked; without it, only in the log.
// No -console: the console opens over the menu and keeps the keyboard focus,
// so a pad's A no longer reaches the menu's dialogs (2026-12-09).
Game.gameArgs = "-nointro +sv_lan 1 -insecure +sv_allow_lobby_connect_only 0";
Game.isolation = "full";
// Deviation from the saved JSON (which predates the MACHENIKE pads): keep
// Steam Input active and vtable-filter it per instance. Validated on this
// game (NOTES.md); needed for pads without an SDL gamecontroller mapping.
Game.steamInputFilter = true;
Game.borderless = false;
Game.goldbergNoOverlay = false;
Game.goldbergDisableLan = false;
Game.kwinKeepAbove = false;

// Every start ends in a "SetLocale('en_US.UTF-8') failed" message box
// (window "Warning", after the intro) that stops the game until OK is
// pressed, and pads can't press it. Seen since 2026-10 with the locale
// present on the host and in the container (a 32-bit setlocale test passes
// there; LOCPATH to a freshly compiled en_US.UTF-8 and turning off
// pressure-vessel's locale generation changed nothing, 2026-12-09). So a
// helper presses Enter on it: on every X display that shows the game's
// window ("Left 4 Dead 2 - OpenGL") and is a gamescope, a window titled
// "Warning" gets Return (xdotool; checked every 2 s for 10 minutes).
const DISMISS_LOCALE_POPUP = `
end=$(( $(date +%s) + 600 ))
while [ $(date +%s) -lt $end ]; do
  for s in /tmp/.X11-unix/X*; do
    d=":\${s##*/X}"
    # only gamescope's own displays (the desktop's X server sees gamescope
    # windows under the game's titles too)
    DISPLAY=$d xdotool search --name '^steamcompmgr$' >/dev/null 2>&1 || continue
    DISPLAY=$d xdotool search --name '^Left 4 Dead 2 - OpenGL$' >/dev/null 2>&1 || continue
    for w in $(DISPLAY=$d xdotool search --name '^Warning$' 2>/dev/null); do
      DISPLAY=$d xdotool windowactivate --sync $w key Return >/dev/null 2>&1
      echo "[janus] L4D2: dismissed the SetLocale popup on $d"
    done
  done
  sleep 2
done`;
let popupHelper = false;

// Co-op: every instance runs on the same (real) Steam account, so "Play With
// Friends" finds nobody. Instead player 1 starts a listen server on the
// chosen campaign (+map, sv_lan 1) and the others +connect to it, each with
// its own server/client port (as in sven-coop.js). NOT WORKING YET
// (2026-12-09, twice): the host gets into the map, the joiner reaches
// "Joining a game", then segfaults while loading the map's particle
// materials (crash dump uploaded by the game; not GPU memory: 2.8 of 10 GB
// used). Hence off by default.
const PORT = 27015;
const CAMPAIGNS = {
  "Dead Center": "c1m1_hotel", "Dark Carnival": "c2m1_highway",
  "Swamp Fever": "c3m1_plankcountry", "Hard Rain": "c4m1_milltown_a",
  "The Parish": "c5m1_waterfront", "The Passing": "c6m1_riverbank",
  "The Sacrifice": "c7m1_docks", "No Mercy": "c8m1_apartment",
  "Crash Course": "c9m1_alleys", "Death Toll": "c10m1_caves",
  "Dead Air": "c11m1_greenhouse", "Blood Harvest": "c12m1_hilltop",
  "Cold Stream": "c13m1_alpinecreek", "The Last Stand": "c14m1_junkyard"};
Janus.addOption("autoCoop", {
  label: "Start a co-op campaign right away",
  description: "Experimental (the joining games crash while loading for " +
               "now). Player 1 starts the campaign below and everyone else " +
               "joins it, without going through the menus (the instances " +
               "share one Steam account, so they can't find each other " +
               "there). Off: everyone starts in the main menu.",
  type: "bool", default: false});
Janus.addOption("campaign", {
  label: "Campaign",
  description: "The campaign player 1 starts (Auto co-op).",
  type: "choice", choices: Object.keys(CAMPAIGNS), default: "Dead Center"});
if (Janus.getOption("autoCoop"))
  Game.staggerSeconds = 40;   // the listen server must be up before the others connect

Game.play = function (ctx) {
  if (!popupHelper) {
    popupHelper = true;
    if (Janus.run(["sh", "-c", "command -v xdotool"]).code === 0)
      Janus.spawn(["sh", "-c", DISMISS_LOCALE_POPUP]);
    else
      Janus.warn("xdotool isn't installed: press OK on each game's " +
                 "\"SetLocale failed\" message with the mouse.");
  }
  if (ctx.options.autoCoop && ctx.numPlayers > 1) {
    ctx.gameArgs.push("-port", String(PORT - 1 + ctx.instance),
                      "+clientport", String(27004 + ctx.instance));
    if (ctx.instance === 1)
      ctx.gameArgs.push("+map", CAMPAIGNS[ctx.options.campaign] || "c1m1_hotel");
    else
      ctx.gameArgs.push("+connect", `127.0.0.1:${PORT}`);
  }
  // Explicit geometry keeps Source from starting at its 640x480 default.
  if (ctx.width && ctx.height) {
    ctx.gameArgs.push("-w", String(ctx.width), "-h", String(ctx.height));
  }
};

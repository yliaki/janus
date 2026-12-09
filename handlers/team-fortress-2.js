// Team Fortress 2 — Source engine, native 64-bit (tf.sh -> tf_linux64).
//
// - Real Steam (no Goldberg), every instance on the user's account.
// - Mann vs. Machine without the matchmaking menus (they can't put several
//   instances of one account in a group): player 1 starts a local listen
//   server on an MvM map (+map, sv_lan 1, -insecure), the others
//   +connect <this machine's LAN address>:27015, each with its own server/client port (as in
//   sven-coop.js). The waves start once everyone has readied up.
//   Validated 2026-12-09 (2 x 1920x540, Decoy, Steam Input mode, two pads):
//   both on the server, each pad moves only its own Heavy, both see each
//   other. One A press on player 2's class menu was lost while player 1's
//   window had the focus (Steam Input); gameplay input reached both.
// - Video: TF2 rewrites tf/videoconfig_linux.cfg to the gamescope canvas on
//   every run; -w/-h only make the first frame right.
// - A crash or kill leaves /tmp/source_engine_<hash>.lock and the next start
//   dies ("fcntl(3) for /tmp/source_engine_*.lock failed"); onStop removes
//   stale ones.
Game.appid = 440;
Game.name = "Team Fortress 2";
Game.maxPlayers = 6;               // an MvM team
Game.hostPlayer = 1;
Game.hostNote = "Runs the Mann vs. Machine server";
Game.isolation = "prefix";
// Gameplay reads pads only through Steam Input (in Janus input mode the
// menus worked but nobody could move, 2026-12-09): Steam Input mode, with
// the per-instance vtable filter so each game sees only its player's pad.
Game.janusInput = false;
Game.steamInputFilter = true;
Game.borderless = false;
Game.kwinKeepAbove = false;
Game.gameArgs = "-novid -insecure +sv_lan 1";

const PORT = 27015;
const MAPS = {
  "Decoy (Normal)": "mvm_decoy", "Coal Town (Intermediate)": "mvm_coaltown",
  "Mannworks (Advanced)": "mvm_mannworks", "Big Rock (Intermediate)": "mvm_bigrock",
  "Rottenburg (Advanced)": "mvm_rottenburg", "Mannhattan (Advanced)": "mvm_mannhattan",
  "Ghost Town (Halloween)": "mvm_ghost_town"};
Janus.addOption("mvm", {
  label: "Start Mann vs. Machine right away",
  description: "Player 1 starts a Mann vs. Machine server on the map below " +
               "and everyone else joins it. Off: everyone starts in the " +
               "main menu.",
  type: "bool", default: true});
Janus.addOption("mvmMap", {
  label: "Mann vs. Machine map",
  description: "The map (and its default mission) player 1 starts.",
  type: "choice", choices: Object.keys(MAPS), default: "Decoy (Normal)"});
if (Janus.getOption("mvm")) {
  Game.launchMessage =
    "Player 1 starts a Mann vs. Machine server, the others join it " +
    "automatically. Pick a class, then everyone readies up (F4 on a " +
    "keyboard) to start the wave.";
}

// The server ignores packets from 127.0.0.1 (no reply even to a server
// query; the LAN address gets one, 2026-12-09), so the others connect to
// this machine's LAN address.
function serverAddress() {
  const r = Janus.run(["sh", "-c",
    "ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \\([0-9.]*\\).*/\\1/p'"]);
  const ip = (r.stdout || "").trim();
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return ip;
  Janus.warn("no LAN address found; joining through 127.0.0.1, which " +
             "Team Fortress 2's server may ignore.");
  return "127.0.0.1";
}

Game.play = function (ctx) {
  if (ctx.width && ctx.height)
    ctx.gameArgs.push("-w", String(ctx.width), "-h", String(ctx.height));
  if (ctx.options.mvm) {
    ctx.gameArgs.push("-port", String(PORT - 1 + ctx.instance),
                      "+clientport", String(27004 + ctx.instance));
    if (ctx.instance === 1)
      // mp_idledealmethod 0: no idle kick (a joiner sitting on the MOTD
      // while the others get ready was "Kicked due to inactivity").
      ctx.gameArgs.push("+maxplayers", "32", "+mp_idledealmethod", "0",
                        "+map", MAPS[ctx.options.mvmMap] || "mvm_decoy");
    else
      ctx.gameArgs.push("+connect", `${serverAddress()}:${PORT}`);
  }
};

// The others connect only once the server is up: player 1's start blocks
// (onInstanceStarted runs before the next instance is launched) until its
// server port is bound, plus a margin for the map to finish loading. A
// fixed 45 s stagger wasn't enough ("Connection failed after 4 retries").
Game.onInstanceStarted = function (ctx) {
  if (!ctx.options.mvm || ctx.instance !== 1 || !(ctx.numPlayers > 1)) return;
  const r = Janus.run(["sh", "-c",
    `for i in $(seq 240); do ss -Huln "sport = :${PORT}" | grep -q . && ` +
    `{ sleep 20; exit 0; }; sleep 1; done; exit 1`], {timeout: 280});
  if (r.code !== 0)
    Janus.warn("the Mann vs. Machine server didn't come up within 4 " +
               "minutes; the others may fail to connect.");
};

Game.onStop = function (ctx) {
  // Stale engine locks (see above); only when no TF2 runs any more.
  if (Janus.run(["pgrep", "-x", "tf_linux64"]).code !== 0)
    Janus.run(["sh", "-c", "rm -f /tmp/source_engine_*.lock"]);
};

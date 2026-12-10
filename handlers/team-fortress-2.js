// Team Fortress 2 — Source engine, native 64-bit (tf.sh -> tf_linux64).
//
// - Real Steam (no Goldberg), every instance on the user's account.
// - Mann vs. Machine without the matchmaking menus (they can't put several
//   instances of one account in a group): player 1 starts a local listen
//   server on an MvM map (+map, sv_lan 1, -insecure), the others
//   +connect <this machine's LAN address>:27015, each with its own server/client port (as in
//   sven-coop.js). The waves start once everyone has readied up.
//   Validated 2026-12-09 through Big Picture (2 x 1920x540, Decoy, Janus
//   input, two pads): both on the server, each pad moves its own player,
//   the upgrade station works with the pad (d-pad picks, A buys, B
//   leaves), Back readies both up and the wave starts.
// - Video: TF2 rewrites tf/videoconfig_linux.cfg to the gamescope canvas on
//   every run; -w/-h only make the first frame right.
// - A crash or kill leaves /tmp/source_engine_<hash>.lock and the next start
//   dies ("fcntl(3) for /tmp/source_engine_*.lock failed"); onStop removes
//   stale ones.
Game.appid = 440;
Game.minimumJanusVersion = "1.0.3";
Game.name = "Team Fortress 2";
Game.maxPlayers = 6;               // an MvM team
Game.hostPlayer = 1;
Game.hostNote = "Runs the Mann vs. Machine server";
Game.isolation = "prefix";
// Controllers: Janus input, each game its own virtual Xbox pad, played
// through TF2's own (legacy) joystick support, which is off by default
// (joystick 0: menus worked but nobody could move). janus_pad.cfg (written
// and copies of Valve's 360controller configs in tf/custom/janus/,
// removed at session end) turn it on and add what a pad lacks: Back = ready up (MvM,
// F4 on a keyboard), Y = change class. Steam Input mode worked for moving
// but offered no way to bind ready.
Game.steamInputFilter = false;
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
// tf_mvm_skill: the server's challenge level for the robot army (1 =
// easiest, 3 = normal, 5 = hardest), applied on top of the mission.
const SKILLS = {"Easiest": 1, "Easy": 2, "Normal": 3, "Hard": 4, "Hardest": 5};
Janus.addOption("difficulty", {
  label: "Robot difficulty",
  description: "How tough the robots are (TF2's own challenge level, on " +
               "top of the mission's difficulty). Easy and Easiest make " +
               "them weaker, for a more relaxed game together.",
  type: "choice", choices: Object.keys(SKILLS), default: "Normal"});
Janus.addOption("mvmMap", {
  label: "Mann vs. Machine map",
  description: "The map (and its default mission) player 1 starts.",
  type: "choice", choices: Object.keys(MAPS), default: "Decoy (Normal)"});
if (Janus.getOption("mvm")) {
  Game.launchMessage =
    "Player 1 starts a Mann vs. Machine server, the others join it " +
    "automatically. Pick a class (A), then everyone readies up to start the " +
    "wave: Back (View) on a controller, F4 on a keyboard. Y changes class.";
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

// TF2 runs 360controller*.cfg itself once it sets up the pad (after any
// +exec on the command line, which it then overrides: Back still opened
// the class menu), so Janus's binds go into copies of those files in
// tf/custom/janus/cfg/, which win over tf/cfg/.
const PAD_CFG_DIR = "tf/custom/janus/cfg";
const PAD_BINDS = `
// Janus split screen: what a pad lacks (removed when the session ends).
joystick 1
bind "BACK" "player_ready_toggle"
bind "JOY7" "player_ready_toggle"
bind "Y_BUTTON" "changeclass"
bind "JOY4" "changeclass"
`;

function writePadCfg(ctx) {
  for (const name of ["360controller.cfg", "360controller-linux.cfg"]) {
    const orig = `${ctx.installDir}/tf/cfg/${name}`;
    const base = Janus.exists(orig) ? Janus.readFile(orig) : "";
    Janus.writeFile(`${ctx.installDir}/${PAD_CFG_DIR}/${name}`, base + "\n" + PAD_BINDS);
  }
  Janus.writeFile(`${ctx.installDir}/${PAD_CFG_DIR}/janus_pad.cfg`,
                  "exec 360controller\nexec 360controller-linux\n");
}

Game.play = function (ctx) {
  writePadCfg(ctx);
  ctx.gameArgs.push("+exec", "janus_pad");
  if (ctx.width && ctx.height)
    ctx.gameArgs.push("-w", String(ctx.width), "-h", String(ctx.height));
  if (ctx.options.mvm) {
    // Again after any saved launch options (a GUI preset with "+sv_lan 0"
    // made the server check Steam tickets: both players run on the same
    // account, and the joiner got "STEAM validation rejected", the host
    // "Invalid STEAM UserID Ticket"). Later arguments win.
    ctx.gameArgs.push("-insecure", "+sv_lan", "1");
    ctx.gameArgs.push("-port", String(PORT - 1 + ctx.instance),
                      "+clientport", String(27004 + ctx.instance));
    if (ctx.instance === 1)
      // mp_idledealmethod 0: no idle kick (a joiner sitting on the MOTD
      // while the others get ready was "Kicked due to inactivity").
      // tf_mvm_min_players_to_start 1: by default the server sits at
      // "Waiting for players" (no readying) until more players than a
      // split screen usually has are in.
      ctx.gameArgs.push("+maxplayers", "32", "+mp_idledealmethod", "0",
                        "+tf_mvm_min_players_to_start", "1",
                        "+tf_mvm_skill", String(SKILLS[ctx.options.difficulty] || 3),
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
  // Only exec'd on Janus's command line, so harmless if it stays.
  // (onStop's ctx has no installDir in every launch path.)
  const dir = Janus.appInstallDir(440);
  if (dir) Janus.run(["rm", "-rf", `${dir}/tf/custom/janus`]);
  // Stale engine locks (see above); only when no TF2 runs any more.
  if (Janus.run(["pgrep", "-x", "tf_linux64"]).code !== 0)
    Janus.run(["sh", "-c", "rm -f /tmp/source_engine_*.lock"]);
};

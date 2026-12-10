// Project Zomboid — Build 42 (tested on 42.22.2), native Linux (Java). Co-op
// is the game's own multiplayer.
//
// Server: the game's dedicated server (start-server.sh's command, Steam off),
// started by instance 1's play() (Janus.spawn: no window, stopped at session
// end). Its world, settings and accounts belong to the profile in player 1's
// seat (profiles/<id>/108600/janus-server, -cachedir), like a solo save: the
// same host profile = the same world next session, a new profile = a new
// world. Player characters are stored in it per account, and a player's
// account is their Janus profile name with a fixed password, so the same
// person gets their character back. The profile menus list each profile's
// world and characters (profileInfo, from a summary written at session end).
//
// Clients run with -nosteam (no Steam identities to clash, so no Goldberg and
// no mirror). Each player's own ~/Zomboid (isolation "full") gets:
//  - db/ServerList.db: "Janus session" = 127.0.0.1:16261 with their account;
//  - payload/JanusAutoJoin, Janus's own small client mod (Lua), switched on in
//    mods/default.txt: it joins the session from the main menu by itself, once
//    per launch (Lua/janus_autojoin.txt carries a session id). The server
//    doesn't list it, so the game drops it once connected. Option "autoJoin";
//    off = Join → Janus session → Join. ("+connect 127.0.0.1:16261" can't do
//    this: the connect popup it opens compares the server list's numeric port
//    with the argument's string and never fills in the account.)
//  - options.ini: windowed at the tile size, the Survival Guide off (option),
//    and the pad switched on: the game reads only pads in its
//    "controller=<guid>" lines (Options → Controller); Janus input's virtual
//    pad is always 030000005e0400008e02000010010000.
// "Spawn together" (default) pins the server's SpawnPoint to one Muldraugh
// house, so everyone starts in the same place (and skips the town picker).
//
// The Terms of Service are accepted for each profile (options.ini
// termsOfServiceVersion=1). Players make a character (pad: B leaves a list,
// A = Next/Play).
//
// Validated 2026-12-07 (headless gamescope, fake pads, 2 x 1920x540): server
// up in seconds, both games join by themselves, character creation on the
// pads, both spawn in the same house and see each other move; each pad only
// drives its own player.
Game.appid = 108600;
Game.minimumJanusVersion = "1.0.3";
Game.name = "Project Zomboid";
Game.maxPlayers = 8;
Game.exeName = "projectzomboid.sh";
Game.isolation = "full";            // own ~/Zomboid per player profile
Game.borderless = false;
Game.steamInputFilter = false;
Game.goldberg = false;
Game.oskEnabled = true;
Game.hostPlayer = 1;
Game.hostNote = "The world is saved in this profile";
Game.launchMessage =
  "Janus starts a Project Zomboid server with player 1's world; everyone's " +
  "game joins it by itself. Make a character, or continue yours (pick the " +
  "profile with the world you want as player 1).";

const PORT = 16261;
const SERVER = "janus";
const ACCOUNT_PASSWORD = "janus";   // local server on 127.0.0.1 only

Janus.addOption("autoJoin", {
  label: "Join automatically",
  description: "Every player's game joins the session from the main menu by " +
               "itself (Janus's small Janus Auto Join mod). Off: pick Join → " +
               "Janus session → Join.",
  type: "bool", default: true});
Janus.addOption("spawnTogether", {
  label: "Spawn together",
  description: "Everyone starts in the same house in Muldraugh (the server's " +
               "SpawnPoint). Off: each player picks a town and gets a random " +
               "house in it.",
  type: "bool", default: true});
Janus.addOption("survivalGuide", {
  label: "Show the Survival Guide",
  description: "The game's guide window that opens over the screen when a " +
               "player first spawns.",
  type: "bool", default: false});
Janus.addOption("coop", {
  label: "Play together (local server)",
  description: "Start a Project Zomboid server for the session and connect " +
               "every player to it. Off = everyone plays single player.",
  type: "bool", default: true});

// The session's world, settings and accounts belong to the profile in player
// 1's seat (its storage: profiles/<id>/108600/janus-server), like a solo save:
// a new world = put a new profile in seat 1; deleting the profile deletes its
// world. The profile menus say what each profile's world holds (profileInfo).
const worldDir = (profilesDir, id, appid) => `${profilesDir}/${id}/${appid}/janus-server`;
const serverDir = ctx => {
  const host = (ctx.players || []).find(p => p.instance === 1);
  return worldDir(ctx.profilesDir, host ? host.profile.id : ctx.profile.id, ctx.appid);
};

// key=value lines of a Project Zomboid .ini: set (or add) keys.
function setIni(file, values) {
  let lines = Janus.exists(file) ? Janus.readFile(file).split("\n").filter(l => l !== "") : [];
  for (const [k, v] of Object.entries(values)) {
    const i = lines.findIndex(l => l.startsWith(k + "="));
    if (i >= 0) lines[i] = `${k}=${v}`;
    else lines.push(`${k}=${v}`);
  }
  Janus.writeFile(file, lines.join("\n") + "\n");
}

// A Muldraugh house from the game's spawnpoints.lua (poor_houses[1]).
const TOGETHER = "10770,10271,0";

// janus-world.json beside the world: its characters (the server's players.db)
// and when it was last played, for the profile menus (profileInfo can't run
// sqlite: it's read-only). Written when a session starts and when it ends.
function summarizeWorld(dir) {
  const py = `
import json, os, sqlite3, sys
d, name = sys.argv[1], sys.argv[2]
db = os.path.join(d, "Saves", "Multiplayer", name, "players.db")
if not os.path.exists(db):
    sys.exit(0)
c = sqlite3.connect("file:" + db + "?mode=ro", uri=True)
rows = c.execute("SELECT username, name, isDead FROM networkPlayers").fetchall()
out = {"characters": [{"user": u, "name": n or u, "dead": bool(dead)} for u, n, dead in rows],
       "lastPlayed": int(os.path.getmtime(db))}
json.dump(out, open(os.path.join(d, "janus-world.json"), "w"))
`;
  const r = Janus.run(["python3", "-c", py, dir, SERVER]);
  if (r.code !== 0) Janus.log(`world summary failed: ${r.stderr}`);
}
let sessionWorld = null;           // remembered for onStop

// Start the server (instance 1 only) and wait for "SERVER STARTED".
function startServer(ctx) {
  const dir = serverDir(ctx);
  Janus.mkdir(`${dir}/Server`);
  summarizeWorld(dir);
  sessionWorld = dir;
  // Missing keys get the server's defaults on its first start.
  setIni(`${dir}/Server/${SERVER}.ini`,
         {SpawnPoint: ctx.options.spawnTogether ? TOGETHER : "0,0,0"});
  const log = `${dir}/janus-server.log`;
  if (Janus.exists(log)) Janus.remove(log);
  // start-server.sh's command, but exec'd: the script runs java as a child,
  // so stopping the spawned script left the server running after the session.
  const pz = `${ctx.installDir}/projectzomboid`;
  Janus.spawn(["sh", "-c",
    'cd "$1" && export PATH="$1/jre64/bin:$PATH" ' +
    'LD_LIBRARY_PATH="$1/natives:$1/jre64/lib/amd64${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" ' +
    'LD_PRELOAD="${LD_PRELOAD:+$LD_PRELOAD:}libjsig.so" && ' +
    'exec "$1/jre64/bin/java" -cp ./:./projectzomboid.jar -Djava.awt.headless=true ' +
    '--enable-native-access=ALL-UNNAMED --add-exports=java.base/jdk.internal.misc=ALL-UNNAMED ' +
    '-Xms2048m -Xmx2048m -XX:+UseZGC -Dzomboid.steam=0 -Dzomboid.znetlog=1 ' +
    '-Djava.library.path=./:./natives/ -XX:-OmitStackTraceInFastThrow ' +
    '-Djava.security.egd=file:/dev/urandom zombie/network/GameServer ' +
    '-servername "$2" -port "$3" -cachedir="$4" -adminpassword "$5" >"$6" 2>&1 </dev/null',
    "sh", pz, SERVER, String(PORT), dir, ACCOUNT_PASSWORD, log], {cwd: pz});
  Janus.progress("Starting the Project Zomboid server...");
  const r = Janus.run(["sh", "-c",
    'for i in $(seq 240); do grep -q "SERVER STARTED" "$1" 2>/dev/null && exit 0; ' +
    'grep -q -E "Exception in thread \\"main\\"|Address already in use" "$1" 2>/dev/null && exit 2; ' +
    'sleep 1; done; exit 1', "sh", log], {timeout: 260});
  if (r.code !== 0)
    Janus.error("Project Zomboid: the local server didn't start (" +
                (r.code === 1 ? "no \"SERVER STARTED\" after 4 minutes" : "it failed") +
                `). Its log: ${log}`);
  Janus.log(`server up on 127.0.0.1:${PORT}, data in ${dir}`);
}

// The player's server list (~/Zomboid/db/ServerList.db, Build 42's SQLite
// format): 127.0.0.1:PORT with this player's account, so the connect popup
// is filled in. python3's sqlite3 (Janus runs on Python).
function serverListEntry(ctx) {
  const zomboid = `${ctx.home}/Zomboid`;
  Janus.mkdir(`${zomboid}/db`);
  const name = ctx.profile.name.replace(/[^A-Za-z0-9_]/g, "").slice(0, 20) || "Player";
  const py = `
import sqlite3, sys
db, port, user, pw, label = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4], sys.argv[5]
c = sqlite3.connect(db)
c.execute("""CREATE TABLE IF NOT EXISTS server (id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, ip TEXT NOT NULL, port INTEGER NOT NULL, serverPassword TEXT,
  description TEXT, mods TEXT, icon BLOB, banner BLOB, panelBackground BLOB,
  screenBackground BLOB, lastOnline TEXT, lastDataUpdate TEXT)""")
c.execute("""CREATE TABLE IF NOT EXISTS account (id INTEGER PRIMARY KEY AUTOINCREMENT,
  serverId INTEGER NOT NULL, playerFirstAndLastName TEXT, username TEXT NOT NULL,
  password TEXT, isSavePassword INTEGER DEFAULT 0, isUseSteamRelay INTEGER DEFAULT 0,
  authType INTEGER DEFAULT 1, icon BLOB, timePlayed INTEGER DEFAULT 0, lastLogon TEXT,
  FOREIGN KEY (serverId) REFERENCES server (id))""")
row = c.execute("SELECT id FROM server WHERE ip='127.0.0.1' AND port=?", (port,)).fetchone()
sid = row[0] if row else c.execute(
  "INSERT INTO server (name, ip, port, serverPassword, description) VALUES (?, '127.0.0.1', ?, '', ?)",
  (label, port, "Janus split-screen session")).lastrowid
if not c.execute("SELECT 1 FROM account WHERE serverId=? AND username=?", (sid, user)).fetchone():
  c.execute("INSERT INTO account (serverId, username, password, isSavePassword, authType) VALUES (?, ?, ?, 1, 1)",
            (sid, user, pw))
c.commit()
`;
  const r = Janus.run(["python3", "-c", py, `${zomboid}/db/ServerList.db`, String(PORT),
                       name, ACCOUNT_PASSWORD, "Janus session"]);
  if (r.code !== 0) Janus.warn(`Project Zomboid: couldn't pre-fill the server list: ${r.stderr}`);
  return name;
}

// ~/Zomboid/options.ini (key=value lines): windowed at the tile size, and the
// player's pad switched on. The game lists every pad it sees but reads only
// those in its "controller=<guid>" lines (Options → Controller): without one,
// the pad did nothing, even on the Terms of Service screen.
const JANUS_PAD_GUID = "030000005e0400008e02000010010000";  // Janus input's Xbox 360 pad
function gameOptions(ctx) {
  const f = `${ctx.home}/Zomboid/options.ini`;
  const values = {showSurvivalGuide: ctx.options.survivalGuide ? "true" : "false"};
  // Terms of Service accepted (what the game writes on ACCEPT): no ToS
  // screen before the game, which stopped new players (EULAs are accepted
  // for the players, AGENTS_WRITE_HANDLERS.md).
  const tos = /^termsOfServiceVersion=(-?\d+)$/m.exec(
    Janus.exists(f) ? Janus.readFile(f) : "");
  if (!tos || Number(tos[1]) < 1) values.termsOfServiceVersion = "1";
  if (ctx.width && ctx.height)
    Object.assign(values, {fullScreen: "false", width: String(ctx.width),
                           height: String(ctx.height)});
  Janus.mkdir(`${ctx.home}/Zomboid`);
  setIni(f, values);
  // The pads this game has seen in this home, and Janus's own.
  let lines = Janus.readFile(f).split("\n").filter(l => l !== "");
  const guids = Janus.glob(`${ctx.home}/Zomboid/joypads/*.config`)
    .map(p => p.split("/").pop().replace(/\.config$/, ""));
  for (const g of [JANUS_PAD_GUID].concat(guids))
    if (!lines.includes(`controller=${g}`)) lines.push(`controller=${g}`);
  Janus.writeFile(f, lines.join("\n") + "\n");
}

// Janus Auto Join: the mod into ~/Zomboid/mods, active in mods/default.txt,
// and this launch's connection details for it.
const MOD_ID = "JanusAutoJoin";
function autoJoin(ctx, user) {
  const z = `${ctx.home}/Zomboid`;
  const stage = `${ctx.saveRoot}/janus-payload`;
  Janus.deployPayload(stage);
  if (Janus.exists(`${z}/mods/${MOD_ID}`)) Janus.remove(`${z}/mods/${MOD_ID}`);
  Janus.copy(`${stage}/${MOD_ID}`, `${z}/mods/${MOD_ID}`);
  const f = `${z}/mods/default.txt`;
  let text = Janus.exists(f) ? Janus.readFile(f) : "VERSION = 1,\n\nmods\n{\n}\n\nmaps\n{\n}\n";
  if (!new RegExp(`mod\\s*=\\s*\\\\?${MOD_ID}\\s*,`).test(text))
    text = text.replace(/mods\s*\{/, `mods\n{\n    mod = ${MOD_ID},`);
  Janus.writeFile(f, text);
  Janus.mkdir(`${z}/Lua`);
  Janus.writeFile(`${z}/Lua/janus_autojoin.txt`,
    `session=${Date.now()}\nip=127.0.0.1\nport=${PORT}\nuser=${user}\n` +
    `password=${ACCOUNT_PASSWORD}\nname=Janus session\n`);
}

Game.play = function (ctx) {
  gameOptions(ctx);
  if (ctx.options.coop) {
    if (ctx.instance === 1) startServer(ctx);
    const user = serverListEntry(ctx);
    const cfg = `${ctx.home}/Zomboid/Lua/janus_autojoin.txt`;
    if (ctx.options.autoJoin) autoJoin(ctx, user);
    else if (Janus.exists(cfg)) Janus.remove(cfg);    // the mod then does nothing
    ctx.gameArgs.push("-nosteam");
  }
};

Game.onStop = function (ctx) {
  if (sessionWorld) summarizeWorld(sessionWorld);
};

// Profile menus: the world this profile hosts as player 1 (its characters),
// so players can tell which profile to put in seat 1.
Game.profileInfo = function (ctx) {
  const f = `${worldDir(ctx.profilesDir, ctx.profile.id, ctx.appid)}/janus-world.json`;
  if (!Janus.exists(f)) return null;
  let w;
  try { w = Janus.readJson(f); } catch (e) { return null; }
  const chars = w.characters || [];
  if (!chars.length) return "World with no characters yet";
  const alive = chars.filter(c => !c.dead);
  const names = alive.map(c => c.name.split(" ")[0]).join(", ");
  const played = (ctx.defaultText.split(" · ").find(p => p.startsWith("played")) || "");
  return [`World: ${alive.length} alive${names ? " (" + names + ")" : ""}` +
          (chars.length > alive.length ? `, ${chars.length - alive.length} dead` : ""),
          played].filter(Boolean).join(" · ");
};

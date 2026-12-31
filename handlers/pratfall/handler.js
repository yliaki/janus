// Pratfall -- Godot 4 (C#/.NET), Windows build under Proton.
//
// Co-op: Steam lobby + SteamNetworkingSockets, both emulated by Goldberg (LAN
// discovery on). The game has its own C# mod loader (mods/<name>/manifest.json,
// ModEntry.ModInit), so payload/janus_coop (source: src/, build: build.sh) does
// the couch work with no patching: player 1's game hosts a lobby with a room
// code made up for this session, the others find it and join, the intro is
// skipped, the analytics dialog is answered "no", voice chat is off and the UI
// is sized for the tile.
//
// Validated 2026-12-30, game 1.4.0.R6385, two instances with virtual pads, tiles
// 1920x540 and 960x1080: auto host/join, the two menu buttons, rejoin after the
// host re-hosts, one pad per tile, pause and options menus.
//
// Notes:
// - mods/ is copied into each instance's mirror: the game writes
//   mods/enabled_mods.json there, which must not reach the real install.
// - EOS (the "crossplay" backend) can't log in with Goldberg's ticket; the
//   Steam backend doesn't need it, and the mod always uses that one.
Game.appid = 4244510;
Game.minimumJanusVersion = "1.0.6";
Game.name = "Pratfall";
Game.exeName = "Pratfall.exe";
Game.maxPlayers = 4;
Game.isolation = "full";
Game.borderless = false;
Game.goldberg = true;
Game.goldbergDisableLan = false; // lobby search needs LAN discovery
Game.goldbergInvites = true;     // the in-game invite board pulls the others in
// Proton copies its Steam/VR dlls into the prefix at every start, and the
// instances share those folders (Janus smart prefix): two starting together
// can crash one with FileNotFoundError.
Game.staggerSeconds = 10;
Game.hostPlayer = 1;
Game.hostNote = "Hosts the lobby; the others join by themselves";
Game.mirrorCopyInstead = ["mods"];

Janus.addOption("autoConnect", {
  label: "Get into one game automatically",
  description: "Player 1 hosts and the others join as soon as the main menu appears. " +
    "Off: use the Host Split / Join Split button on the main menu.",
  type: "bool",
  default: true,
});
Janus.addOption("uiScale", {
  label: "UI scale",
  description: "auto: in split screen up to 2x (the size of a full screen), lowered on screens that would not fit.",
  type: "choice",
  choices: ["auto", "1.0", "1.2", "1.4", "1.6", "1.8", "2.0"],
  default: "auto",
});
Janus.addOption("skipIntro", {
  label: "Skip intro screens",
  type: "bool",
  default: true,
});
Janus.addOption("oneSoundtrack", {
  label: "Music from player 1 only",
  type: "bool",
  default: true,
});
Janus.addOption("voiceChat", {
  label: "In-game voice chat",
  description: "Off by default: on one couch it only echoes.",
  type: "bool",
  default: false,
});

Game.launchMessage = Janus.getOption("autoConnect")
  ? "Player 1 hosts; the others join by themselves. Just wait at the menu."
  : "Player 1: Host Split on the main menu. Then the others: Join Split.";

// One room per session (this script is evaluated once per launch).
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
let room = "";
for (let i = 0; i < 6; i++) room += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];

Game.onMirrorReady = function (ctx) {
  Janus.deployPayload(ctx.gameDir + "/mods");
};

Game.play = function (ctx) {
  const flag = (on) => (on ? "1" : "0");
  ctx.env.JANUS_PRATFALL_ROLE = ctx.instance === 1 ? "host" : "join";
  ctx.env.JANUS_PRATFALL_INSTANCE = String(ctx.instance);
  ctx.env.JANUS_PRATFALL_ROOM = room;
  ctx.env.JANUS_PRATFALL_PLAYERS = String(ctx.numPlayers || 1);
  ctx.env.JANUS_PRATFALL_AUTOCONNECT = flag(ctx.options.autoConnect);
  ctx.env.JANUS_PRATFALL_UISCALE = ctx.options.uiScale;
  ctx.env.JANUS_PRATFALL_SKIP_INTRO = flag(ctx.options.skipIntro);
  ctx.env.JANUS_PRATFALL_MUTE_MUSIC = flag(ctx.options.oneSoundtrack && ctx.instance > 1);
  ctx.env.JANUS_PRATFALL_VOICE = flag(ctx.options.voiceChat);
};

// Progress (unlocks, cosmetics) is the game's own binary save in the profile's
// prefix; say whether there is one.
Game.profileInfo = function (ctx) {
  const save = ctx.saveRoot +
    "/compatdata/pfx/drive_c/users/steamuser/AppData/Roaming/Pratfall/save_data/savegame..sav";
  return Janus.exists(save) ? `Has Pratfall progress · ${ctx.defaultText}` : "No Pratfall progress yet";
};

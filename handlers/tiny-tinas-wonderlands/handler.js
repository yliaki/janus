// Tiny Tina's Wonderlands — Unreal Engine 4 (Gearbox's Borderlands 3
// branch), Windows, Proton. Co-op over LAN between the players' copies
// (validated 2026-12-10: player 2 joined player 1's game, both in Snoring
// Valley, each seeing the other move).
//  - Goldberg: on the real account only one copy signs in (the second stays
//    at "Signing in"); under Goldberg every copy signs in offline as its own
//    player. Its LAN discovery stays on (goldbergDisableLan = false).
//  - janus_hostfix.so (hostfix/, LD_PRELOAD): the host advertises its
//    address by resolving its own hostname, which Debian/Ubuntu map to
//    127.0.1.1. The joining copy sent to 127.0.1.1, the host's replies came
//    from 127.0.0.1 and were dropped, so the join timed out ("Connection
//    Error"). The hostname now resolves to the LAN address. (Also needed
//    between two PCs: each would send to itself.)
//  - bifrost.dll patch (below): the host then crashed in Gearbox's SHiFT
//    library on the first join (no SHiFT user offline).
// The PC version has no split screen (one copy with both controllers: the
// second pad's Start did nothing), so Game.localMultiplayer doesn't apply.
// Each player needs a character of their own first (New Game in their own
// copy); the join then asks which one to bring.
Game.appid = 1286680;
Game.minimumJanusVersion = "1.0.3";
Game.name = "Tiny Tina's Wonderlands";
Game.maxPlayers = 4;
Game.isolation = "full";
Game.borderless = false;
Game.goldberg = true;              // a Steam identity per player (sign-in)
Game.exeName = "Wonderlands.exe";
Game.launchMessage =
  "First start: accept the EULA and Terms of Service (D-pad left, A) and " +
  "submit your name; every player makes a character (Play -> New Game).\n\n" +
  "Playing together: player 1 starts their game. The others open Social " +
  "(pause menu or main menu), press RB until the LAN tab, choose player " +
  "1's game with A and pick their character.";
Game.goldbergDisableLan = false;

// bifrost.dll (Gearbox SHiFT): when a player joins, the host calls
// bifrost::messaging::getPeersInRoom(User&, RoomId, callback) with no SHiFT
// user (offline): null dereference, the host crashes. Patch: a null user
// takes the function's own "no room" path (logs, calls back with an error).
// 15 bytes in the int3 padding before the function + the RoomId check:
//   cave: test edx,edx / jz error / test rsi,rsi / jnz normal / jmp site+5
//   site: jmp cave / xor edx,edx / nop   (then the error path)
const BIFROST = "Engine/Binaries/ThirdParty/bifrost/x64/Release/bifrost.dll";
const BIFROST_FIND = "5dc3cccccccccccccccccccccccccccccc40555657488d6c24804881ec8001000048c7442450feffffff48899c24a8010000488b05304157004833c448894578498bf8488bf14c89456085d20f85b3000000";
const BIFROST_REPL = "5dc385d2744c4885f60f85f6000000eb3e40555657488d6c24804881ec8001000048c7442450feffffff48899c24a8010000488b05304157004833c448894578498bf8488bf14c894560e9b3ffffff31d290";

Game.onMirrorReady = function (ctx) {
  // Writes break the mirror's links first: these land in this player's copy.
  const bf = `${ctx.gameDir}/${BIFROST}`;
  if (Janus.binaryPatch(bf, BIFROST_FIND, BIFROST_REPL) !== 1 &&
      Janus.binaryPatch(bf, BIFROST_REPL, BIFROST_REPL) !== 1)  // already patched?
    Janus.warn("Tiny Tina's Wonderlands: bifrost.dll differs from the version Janus " +
               "patches (game updated?): the host may crash when someone joins.");
  Janus.copy(Janus.payloadPath("janus_hostfix.so"), `${ctx.gameDir}/janus_hostfix.so`);
};

Game.play = function (ctx) {
  // Own hostname -> LAN address (hostfix/janus_hostfix.c): the host
  // advertises it to the players joining.
  const pre = ctx.env.LD_PRELOAD;
  ctx.env.LD_PRELOAD = `${ctx.gameDir}/janus_hostfix.so` + (pre ? ":" + pre : "");
};

// R.E.P.O. — Unity (Mono), Proton. semiwork's network stack: a Steam lobby
// (Facepunch.Steamworks) carries the Photon room; gameplay and voice run on
// Photon Cloud. Same recipe as Content Warning (content-warning.js):
//  - Goldberg: each instance its own Steam identity, the Steam lobby and its
//    invites emulated between the instances (gbe_fork LAN).
//  - Photon logs in with a Steam session ticket ("Getting Steam Auth
//    Ticket..."), which semiwork's Photon app validates with Valve: real
//    tickets from the running Steam client (Game.goldbergRealTicket).
//  - Every ticket is the same real account, so Photon gives every instance
//    the same UserId: PUN's CheckUserOnJoin is patched off in the mirror's
//    PhotonRealtime.dll (same PUN build as Content Warning's).
// Validated 2026-12-10 (v0.5.4, build 26893562): player 1 hosted a Private
// Game and pressed Invite, player 2's copy joined the lobby by itself, both
// started the level together, each pad driving its own robot. The game
// keeps a 16:9 picture: in a 32:9 half-screen tile it's pillarboxed.
Game.appid = 3241660;
Game.minimumJanusVersion = "1.0.3";
Game.name = "R.E.P.O.";
Game.maxPlayers = 4;
Game.launchMessage =
  "To play together: one player chooses Private Game (\"Haha yes!\", a " +
  "region, New Game, Skip the password), then Invite in the lobby: the " +
  "others are pulled into the lobby automatically. Then Start Game.";
Game.isolation = "full";
Game.steamInputFilter = false;    // as PEAK/Content Warning (plain evdev)
Game.goldberg = true;
Game.goldbergDisableLan = false;
Game.goldbergDebug = true;        // logs invites + lobby IDs (diagnostics)
Game.goldbergAutoJoin = false;
Game.goldbergInvites = true;      // in-game "Invite" pulls in running instances
Game.goldbergRealTicket = true;   // real Steam ticket for semiwork's Photon app
Game.oskEnabled = true;

// Photon.Realtime.LoadBalancingPeer.RoomOptionsToOpParameters marks rooms
// CheckUserOnJoin twice (flags |= 1, op[232] = true): both ldc.i4.1 ->
// ldc.i4.0 so the rooms accept the same UserId more than once.
const CHECK_USER_ON = "0717600b0320e800000017";
const CHECK_USER_OFF = "0716600b0320e800000016";

Game.onMirrorReady = function (ctx) {
  const n = Janus.binaryPatch("REPO_Data/Managed/PhotonRealtime.dll",
                              CHECK_USER_ON, CHECK_USER_OFF);
  if (n !== 1) Janus.warn("R.E.P.O.: couldn't find PUN's CheckUserOnJoin in " +
                          `PhotonRealtime.dll (patched ${n}) — game update? ` +
                          "Joining a second instance will fail with \"UserId " +
                          "already joined\".");
};

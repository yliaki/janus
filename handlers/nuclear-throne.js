// Nuclear Throne — GameMaker, 64-bit but scout-era: it links
// libcrypto.so.1.0.0, which only the scout runtime still ships, so force the
// scout-on-soldier stack (Game.runtime). Launch the ELF directly — the
// shipped run.sh hardcodes DISPLAY=:0, which is wrong inside gamescope.
// On X11 sessions the game may additionally want gamescope "-g
// --force-grab-cursor"; the Wayland config doesn't need it.
// Co-op: the base game (u101) has LOCAL co-op only (CO-OP on the main menu:
// several pads, one screen). Its online co-op is the separate Nuclear Throne
// Together mod (a Windows exe from itch.io), not in the Steam build, and the
// lobby code in the data never surfaces in a menu (checked 2026-12-09: main
// menu, CO-OP, settings, pause; Janus input, 2 x 1920x540). So the instances
// can't play together: under Janus every player has their own run.
Game.appid = 242680;
Game.minimumJanusVersion = "1.0.3";
Game.name = "Nuclear Throne";
Game.exeName = "nuclearthrone";
Game.runtime = "scout";
Game.isolation = "prefix";
Game.goldberg = true;
Game.kwinKeepAbove = false;
Game.maxPlayers = 4;
Game.launchMessage =
  "Nuclear Throne has no online co-op of its own: every player plays their " +
  "own run. For co-op, play the game's CO-OP mode outside Janus (all pads " +
  "on one screen).";

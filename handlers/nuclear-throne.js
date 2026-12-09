// Nuclear Throne — GameMaker, 64-bit but scout-era: it links
// libcrypto.so.1.0.0, which only the scout runtime still ships, so force the
// scout-on-soldier stack (Game.runtime). Launch the ELF directly — the
// shipped run.sh hardcodes DISPLAY=:0, which is wrong inside gamescope.
// On X11 sessions the game may additionally want gamescope "-g
// --force-grab-cursor"; the Wayland config doesn't need it.
// Co-op: the game's online co-op runs on Steam lobbies (its data has
// +connect_lobby and lobby code), so Goldberg LAN discovery and invites are
// on. NOT yet validated (2026-12-09: the test machine's Steam Input setting
// for the game is "Use default settings", which neither input mode accepts).
Game.appid = 242680;
Game.name = "Nuclear Throne";
Game.exeName = "nuclearthrone";
Game.runtime = "scout";
Game.isolation = "prefix";
Game.goldberg = true;
Game.kwinKeepAbove = false;
Game.maxPlayers = 2;               // the game's online co-op is for two
Game.goldbergDisableLan = false;   // the instances find each other's lobby
Game.goldbergInvites = true;

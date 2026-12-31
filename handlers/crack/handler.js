// CRACK (Steam 4312190) — native Linux Unity 6 (Mono), Mirror over Steam P2P
// (FizzySteamworks + Steam lobbies), so Goldberg covers it on one machine.
//
// Getting into one game (payload/JanusCrack.dll, source in plugin/):
//   - players 2+ watch for player 1's Steam lobby from the main menu and join
//     it through the game's own SteamLobby.JoinLobby;
//   - player 1's game continues the newest save by itself (option autoHost);
//     with no save yet, player 1 picks Play > mode > slot and the others
//     follow.
// Invites/the Join screen still work (LAN discovery on, friends-only lobby).
//
// UI scale: Janus's JanusUiScale.dll (vendor/unity_uiscale, a copy in
// payload/), loaded through Game.bepinexPlugins because Game.unityUiScale
// only supports Proton builds; BepInEx's Linux Doorstop is used.
//
// The game notices BepInEx ("mods detected" notice; no achievements or
// leaderboards, saves flagged the same way). Under Goldberg neither would
// reach Steam anyway. All instances are equally "modded", which the game
// requires to join each other. These saves are Janus's own per-profile ones,
// never the real install's.
//
// Per profile: ~/.config/unity3d/Rafoli/CRACK in the profile's own home
// (saves, settings.json). Voice chat is muted by default (players share a
// room: open mics on one machine would echo), music plays in player 1 only.
Game.appid = 4312190;
Game.minimumJanusVersion = "1.0.6";
Game.name = "CRACK";
Game.maxPlayers = 4;
Game.isolation = "full";
Game.borderless = false;
Game.steamInputFilter = false;   // SteamInput is only used to pick button glyphs
Game.goldberg = true;
Game.goldbergDisableLan = false; // the lobby is found over LAN
Game.goldbergInvites = true;
Game.bepinexPlugins = ["JanusCrack.dll", "JanusUiScale.dll"];

Janus.addOption("autoHost", {
  label: "Player 1 starts the game by itself",
  description: "continue (default): player 1's newest save loads from the main " +
               "menu; without a save you choose in the menu. story / " +
               "incremental: that mode's newest save, or a new game. off: always " +
               "choose in the menu. The others join player 1 either way.",
  type: "choice", choices: ["continue", "story", "incremental", "off"],
  default: "continue"});
Janus.addOption("autoJoin", {
  label: "Join player 1 automatically",
  description: "Players 2+ join player 1's game as soon as it starts. Off: use " +
               "Join in the main menu.",
  type: "bool", default: true});
Janus.addOption("uiScale", {
  label: "UI scale",
  description: "Bigger menus and HUD. auto = as big as on a whole 1080p screen; " +
               "1.0 = the game's own size.",
  type: "choice",
  choices: ["auto", "1.0", "1.25", "1.5", "1.75", "2.0", "2.25", "2.5"],
  default: "auto"});
Janus.addOption("voiceChat", {
  label: "In-game voice chat",
  description: "Off (default) because everyone is in the same room.",
  type: "bool", default: false});
Janus.addOption("importSave", {
  label: "Copy my save into",
  description: "Copy your real CRACK saves into a player's profile if it has none " +
               "yet: \"first\" = the Steam account's player, \"all\" = everyone. " +
               "Your real saves are never written. none = fresh start.",
  type: "choice", choices: ["none", "first", "all"], default: "none"});

const REL = ".config/unity3d/Rafoli/CRACK";

Game.launchMessage = Janus.getOption("autoHost") === "off"
  ? "Player 1 chooses Play, a mode and a save slot. The others join by themselves."
  : "Player 1's last save loads by itself (no save yet: choose Play, a mode and " +
    "a slot). The others join by themselves.";

function slots(dir) {
  const out = [];
  for (const [prefix, name] of [["world_slot", "Story"], ["incremental_slot", "Incremental"]])
    for (let i = 0; i < 3; i++) {
      if (!Janus.exists(`${dir}/${prefix}${i}.json`)) continue;
      let day = "";
      try {
        const meta = Janus.readJson(`${dir}/${prefix}${i}.meta.json`);
        if (name === "Story" && meta.day > 0) day = ` day ${meta.day}`;
      } catch (e) {}
      out.push(`${name} ${i + 1}${day}`);
    }
  return out;
}

Game.profileInfo = function (ctx) {
  const list = slots(`${ctx.saveRoot}/home/${REL}`);
  return list.length ? list.join(", ").slice(0, 60) : null;
};

function uiFactor(choice, w, h) {
  if (choice !== "auto") return parseFloat(choice) || 1;
  if (!(w > 0 && h > 0)) return 1;
  const eff = Math.min(h, w * 9 / 16);
  return Math.max(1, Math.min(2.5, Math.round(1080 / eff * 4) / 4));
}

function importSave(ctx, dir) {
  const mode = ctx.options.importSave;
  if (!(mode === "all" || (mode === "first" && ctx.profile.owner))) return;
  if (slots(dir).length) return;
  const files = Janus.glob(`~/${REL}/world_slot*.*`)
    .concat(Janus.glob(`~/${REL}/incremental_slot*.*`));
  for (const f of files) Janus.copy(f, `${dir}/${f.split("/").pop()}`);
  Janus.log(files.length ? `copied ${files.length} save file(s) into ${dir}`
                         : "no real save found; starting fresh");
}

// settings.json: only what matters for split screen; the game fills in the rest.
function writeSettings(ctx, dir) {
  const path = `${dir}/settings.json`;
  let s = {};
  try { s = Janus.readJson(path); } catch (e) {}
  s.offlineMode = 0;           // an offline host has no lobby to join
  s.publicLobby = 0;
  s.inviteOnlyLobby = 0;
  s.resolutionWidth = 0;       // 0 = the "desktop", which is the tile
  s.resolutionHeight = 0;
  if (!ctx.options.voiceChat) {
    s.pushToTalk = 1;
    s.micVolume = 0;
    s.voiceVolume = 0;
  } else if (s.micVolume === 0 && s.voiceVolume === 0) {
    s.pushToTalk = 0;
    s.micVolume = 1;
    s.voiceVolume = 1;
  }
  // Music in player 1 only; a profile gets its own volume back as player 1.
  const kept = `${ctx.saveRoot}/janus-music-volume.txt`;
  if (ctx.instance > 1) {
    if (!Janus.exists(kept))
      Janus.writeFile(kept, String(s.musicVolume === undefined ? 0.25 : s.musicVolume));
    s.musicVolume = 0;
  } else if (Janus.exists(kept)) {
    s.musicVolume = parseFloat(Janus.readFile(kept)) || 0.25;
    Janus.remove(kept);
  }
  Janus.writeJson(path, s);
}

Game.play = function (ctx) {
  const dir = `${ctx.home}/${REL}`;
  Janus.mkdir(dir);
  importSave(ctx, dir);
  writeSettings(ctx, dir);

  const host = (ctx.players || []).find(p => p.instance === 1);
  if (ctx.instance === 1) {
    if (ctx.options.autoHost !== "off") ctx.env.JANUS_CRACK_HOST = ctx.options.autoHost;
  } else if (ctx.options.autoJoin && host && host.profile && host.profile.steamId) {
    ctx.env.JANUS_CRACK_JOIN = String(host.profile.steamId);
  }

  const scale = uiFactor(ctx.options.uiScale, ctx.width, ctx.height);
  if (scale > 1) ctx.env.JANUS_UI_SCALE = String(scale);

  // BepInEx logging costs frame time; only with -v.
  const on = ctx.verbose ? "true" : "false";
  Janus.writeFile(`${ctx.gameDir}/BepInEx/config/BepInEx.cfg`,
    `[Logging.Console]\nEnabled = false\n\n[Logging.Disk]\nEnabled = ${on}\n`);

  if (ctx.width && ctx.height)
    ctx.gameArgs.push("-screen-fullscreen", "0",
                      "-screen-width", String(ctx.width),
                      "-screen-height", String(ctx.height));
};

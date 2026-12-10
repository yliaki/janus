// PEAK — Unity, Proton. Validated two-pad 50/50 split on KWin Wayland.
// Same-host co-op via Goldberg INVITES, joining RUNNING
// instances: all instances launch in parallel; clicking "Invite players" in
// ANY instance calls ActivateGameOverlayInviteDialog(lobby), which gbe_fork
// turns into a real InviteUserToLobby to every LAN friend (= the other
// instances) when auto_send_invite.txt is present. With no overlay, a received
// lobby invite always fires GameLobbyJoinRequested, which PEAK handles by
// joining. Game.goldbergInvites does the gbe_fork setup; needs LAN
// discovery ON (goldbergDisableLan = false). See NOTES.md.
Game.appid = 3527290;
Game.minimumJanusVersion = "1.0.3";
Game.name = "PEAK";
Game.maxPlayers = 4;
Game.launchMessage =
  "To play together: one player chooses \"Invite players\" in their game; " +
  "the others are pulled into it automatically, nothing to type.";
Game.isolation = "full";
// NO Steam Input filter: PEAK never calls ISteamInput (its Assembly-CSharp
// has no Steam Input references, NOTES.md "Which games actually use the
// Steam Input API"), and under Goldberg no Steam Input reaches it anyway.
// The filter blocks physical-pad evdev, leaving only Steam's virtual pads,
// which Steam routes to the focused tile -> both pads drove instance 1,
// none drove instance 2 (2026-10-07). Plain evdev filtering is correct.
Game.steamInputFilter = false;
Game.goldberg = true;
Game.goldbergDisableLan = false;
Game.goldbergDebug = true;        // logs invites + lobby IDs (diagnostics)
Game.goldbergAutoJoin = false;    // invites replace wait-for-host + connect_lobby
Game.goldbergInvites = true;      // "Invite players" pulls in running instances
Game.oskEnabled = true;
Game.unityUiScale = true;         // "UI scale" option (BepInEx, NOTES.md)
Game.resizeGame = "unity";        // re-flow: the plugin resizes it to its new tile

// Unity PlayerPrefs DWORDs in the prefix's registry (HKCU\Software\<key>),
// set only where the game hasn't stored a value yet. The prefix isn't
// running before launch, so user.reg can be edited as text.
function seedRegistry(ctx, key, vals) {
  const reg = `${ctx.winePrefix}/user.reg`;
  if (!ctx.winePrefix || !Janus.exists(reg)) return;
  const head = `[${key}]`;   // as written in user.reg: Software\\Company\\Game
  const lines = Janus.readFile(reg).split("\n");
  let start = lines.findIndex(l => l.startsWith(head));
  if (start < 0) { lines.push("", `${head} 0`); start = lines.length - 1; }
  let end = start + 1;
  while (end < lines.length && !lines[end].startsWith("[")) end++;
  for (const [name, v] of Object.entries(vals)) {
    if (lines.slice(start, end).some(l => l.startsWith(`"${name}"=`))) continue;
    lines.splice(end - (lines[end - 1] === "" ? 1 : 0), 0, `"${name}"=dword:${(v >>> 0).toString(16).padStart(8, "0")}`);
    end++;
  }
  Janus.writeFile(reg, lines.join("\n"));
}

// The first-start setup page (settings walkthrough) of a fresh profile:
// skipped, the game's defaults kept.
Game.play = function (ctx) {
  seedRegistry(ctx, "Software\\\\LandCrab\\\\PEAK", {"FirstTimeStartup2_h2450863645": 1});
};

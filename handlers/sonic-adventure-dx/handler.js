// Sonic Adventure DX — the Steam port (2010 "Director's Cut" launcher +
// game), Windows, Proton. No online co-op: under Janus every player plays
// their own game, each with their own prefix and Goldberg identity.
//
// The game reads system_config.xml / input_config.xml / keycap_config.xml
// from its install folder, written by AppLauncher.exe (mouse-only settings
// window); without them it crashed at start. play() writes them there
// (backed up and restored when the session ends, as the launcher itself
// writes there): the tile's resolution, the GPU's PCI ids as the launcher
// writes them (zeros crashed too), and the launcher's input defaults
// (payload/). No Goldberg: its 32-bit steam_api.dll crashed this exe, and
// the game has no network play anyway. Validated 2026-12-10: the intro
// plays in the tile (4:3, pillarboxed).
// Multiplayer: SADX has none built in; the community multiplayer mod
// needs the SADX Mod Loader on the 2004 version (the Steam version
// converted with the Windows-only SADX Mod Installer), not done here.
Game.appid = 71250;
Game.name = "Sonic Adventure DX";
Game.maxPlayers = 4;
Game.isolation = "full";
Game.borderless = false;
Game.goldberg = false;
Game.exeName = "Sonic Adventure DX.exe";
Game.launchMessage =
  "Sonic Adventure DX has no multiplayer: every player plays their own game.";

// The adapter as the launcher writes it: the GPU's PCI vendor/device ids
// (with zeros the game crashed at start). From the host's first GPU.
function gpuIds() {
  const r = Janus.run(["sh", "-c", "for d in /sys/class/drm/card*/device; do " +
    "[ -r $d/vendor ] && { printf '%d %d' $(cat $d/vendor) $(cat $d/device); exit; }; done"]);
  const m = /(\d+) (\d+)/.exec(r.stdout || "");
  return m ? {vendor: m[1], device: m[2]} : {vendor: "4318", device: "0"};
}
let GPU = null;

Game.play = function (ctx) {
  const dir = ctx.installDir;
  for (const f of ["system_config.xml", "input_config.xml", "keycap_config.xml"])
    Janus.backup(`${dir}/${f}`);       // restored (or removed) at session end
  GPU = GPU || gpuIds();
  const w = ctx.width || 1920, h = ctx.height || 1080;
  Janus.writeFile(`${dir}/system_config.xml`,
    '<?xml version="1.0" ?>\n' +
    '<graphics_adapters selected_id="0">\n' +
    `    <adapter vendorid="${GPU.vendor}" deviceid="${GPU.device}" width="${w}" height="${h}" refresh="60" ` +
    'adapter_name="\\\\.\\DISPLAY1" adapter_description="" ' +
    'adapter_id="MONITOR\\Default_Monitor\\{4D36E96E-E325-11CE-BFC1-08002BE10318}\\0000" />\n' +
    '</graphics_adapters>\n' +
    '<custom_gfx_options AA="0" v_sync="1" fxaa="1" windowed="0" />\n' +
    '<audio_adapters output_device_id="00000000-0000-0000-0000-000000000000" ' +
    'output_device_name="" input_device_id="00000000-0000-0000-0000-000000000000" ' +
    'input_device_name="" se_volume="80" voice_volume="80" bgm_volume="80" />\n');
  Janus.deployPayload(dir);           // input_config.xml, keycap_config.xml
};

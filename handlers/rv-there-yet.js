// RV There Yet? — Unreal Engine, Proton. "Renderer" option: dx12 (default)
// or dx11. dx11 used to be forced (D3D12/VKD3D rubber-banded under gamescope
// on NVIDIA, NOTES.md), but dx11 crashes after driving a while; dx12 ran a
// 2-player session without crash or visible rubber-banding (2026-12-05).
// The game has no Vulkan RHI of its own (-vulkan refuses to start). Wired pad
// preferred (wireless Xbox pads renumber evdev on reconnect). Sheet mirrors
// the tuned GUI config; -ResX/-ResY come from the tile in play().
Game.minimumJanusVersion = "1.0.3";  // (1.0.1+: older Janus kept a saved -dx11 next to
                                     // the renderer option's flag, "mutually exclusive")
Game.appid = 3949040;
Game.name = "RV There Yet?";
Game.launchMessage =
  "To play together: player 1 chooses New Game, types a game name (L3+R3 " +
  "opens the on-screen keyboard), Start Game, then in the pause menu " +
  "(Start) Invite Friends: the others join automatically.";
// New Game needs a typed name (3-8 characters). Validated 2026-12-09 with
// pads only: name via the OSK, pause menu -> Invite Friends, player 2 in.
Game.oskEnabled = true;
Game.gameArgs = "-fullscreen";
Game.exeName = "Ride-Win64-Shipping.exe";   // UE4SS (unrealUiFit) goes next to it
Game.isolation = "prefix";
Game.borderless = false;
Game.goldberg = true;
Game.goldbergNoOverlay = false;
Game.goldbergDisableLan = false;
Game.goldbergInvites = true;      // in-game invite joins running instances (validated)
Game.unrealUiScale = true;        // "UI scale" options: Engine.ini (unreal.py)
Game.unrealUiFit = true;          // ... fitted per screen via UE4SS (unreal.py); main menu
Game.resizeGame = "unreal";       // re-flow: the UE4SS mod runs r.SetRes to its new tile
                                  // 1.05 in 1920x540 (its sign stack fills the height at 1.0);
                                  // in-game HUD not checked yet (2026-10-25)
Game.steamInputFilter = true;
Game.kwinKeepAbove = false;

Janus.addOption("renderer", {
  label: "Renderer",
  description: "dx12: DirectX 12 (VKD3D-Proton). dx11: DirectX 11 (DXVK), " +
               "the earlier default (crashed after driving a while). Both run on Vulkan under Proton; the game has " +
               "no Vulkan renderer of its own (-vulkan: \"the project is not " +
               "configured to support it\").",
  type: "choice", choices: ["dx12", "dx11"], default: "dx12"});

Game.play = function (ctx) {
  ctx.gameArgs.push("-" + (ctx.options.renderer || "dx12"));
  if (ctx.width && ctx.height) {
    ctx.gameArgs.push("-ResX=" + ctx.width, "-ResY=" + ctx.height);
  }
};

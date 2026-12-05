`payload/JanusCursorFix.dll` = built from `plugin/JanusCursorFix.cs` (Janus's own
code, `plugin/build.sh "<install>/How to Fish/How to Fish_Data/Managed"`, needs
mono-mcs; references the game's Unity assemblies and BepInEx by name only). A
BepInEx 5 plugin deployed via `Game.bepinexPlugins`: How to Fish hides and locks
the cursor in its menus while the player's control scheme is "Gamepad" and only
re-checks on menu or pause changes, so a tile whose player had the pad when the
main menu came up kept no mouse cursor there. While the game is in a menu, paused
or "thinking" with the cursor hidden, the plugin shows and frees it on any mouse
movement, click or scroll. Gameplay (cursor locked for mouse-look) is untouched.

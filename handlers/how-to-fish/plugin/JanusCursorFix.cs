// BepInEx 5 plugin for Janus: give How to Fish its menu cursor back when the
// mouse is used.
//
// The game decides the cursor in PlayerCamera.ToggleMouse(visible): visible in
// menus (MainMenuManager.IsInMenu, PauseManager.IsPaused,
// PlayerThinking.IsThinking), but hidden and locked whenever the player's
// control scheme isn't "Keyboard". It only runs on menu/pause changes, never
// when the scheme changes, so an instance whose scheme was "Gamepad" when the
// main menu came up kept a hidden, locked cursor there for good: the mouse did
// nothing in that tile (gamescope even switches to relative mouse mode for a
// hidden, locked cursor). Here, while the game is in one of those menu states
// with the cursor hidden, any mouse movement, click or scroll shows and frees
// it, as ToggleMouse would have for the keyboard scheme. Gameplay (cursor
// locked for mouse-look) is left alone.
using System.Reflection;
using BepInEx;
using UnityEngine;
using UnityEngine.InputSystem;

[BepInPlugin("janus.howtofish.cursor", "Janus: How to Fish menu cursor", "1.0.0")]
public class JanusCursorFix : BaseUnityPlugin
{
    const BindingFlags Static = BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic;

    PropertyInfo isPaused, isThinking;
    FieldInfo isInMenu, mouseLocked;
    bool resolved, broken;

    void Update()
    {
        if (broken || Cursor.visible) return;
        try
        {
            if (!resolved) Resolve();
            if (!InMenu() || !MouseUsed()) return;
            Cursor.lockState = CursorLockMode.None;
            Cursor.visible = true;
            if (mouseLocked != null) mouseLocked.SetValue(null, false);
            Logger.LogInfo("mouse used in a menu: cursor shown");
        }
        catch (System.Exception e)
        {
            broken = true;
            Logger.LogWarning("disabled after an error (game update?): " + e);
        }
    }

    void Resolve()
    {
        resolved = true;
        isPaused = Type("PauseManager")?.GetProperty("IsPaused", Static);
        isThinking = Type("PlayerThinking")?.GetProperty("IsThinking", Static);
        isInMenu = Type("MainMenuManager")?.GetField("IsInMenu", Static);
        mouseLocked = Type("PlayerCamera")?.GetField("_mouseLocked", Static);
        if (isPaused == null && isThinking == null && isInMenu == null)
        {
            broken = true;
            Logger.LogWarning("menu state not found (game update?): disabled");
        }
    }

    static System.Type Type(string name) => System.Type.GetType(name + ", Assembly-CSharp");

    bool InMenu() =>
        (isInMenu != null && (bool)isInMenu.GetValue(null)) ||
        (isPaused != null && (bool)isPaused.GetValue(null, null)) ||
        (isThinking != null && (bool)isThinking.GetValue(null, null));

    static bool MouseUsed()
    {
        var m = Mouse.current;
        if (m == null) return false;
        return m.delta.ReadValue().sqrMagnitude > 0f || m.scroll.ReadValue().sqrMagnitude > 0f ||
               m.leftButton.wasPressedThisFrame || m.rightButton.wasPressedThisFrame ||
               m.middleButton.wasPressedThisFrame;
    }
}

// JanusShift: BepInEx 6 (IL2CPP) plugin for Shift At Midnight in Janus
// split screen. Env (set by handler.js):
//   JANUS_SHIFT_ROLE      host | join
//   JANUS_SHIFT_AUTOJOIN  1: the host pulls the other players into its lobby
//   JANUS_SHIFT_READY     1: joiners press Ready by themselves
//   JANUS_SHIFT_VOICE     0: don't transmit the game's voice chat
//   JANUS_SHIFT_SKIPINTRO 1: answer the first-run story and pet screens
//   JANUS_SHIFT_PETNAME   the pet's name then (the player's name)
//   JANUS_SHIFT_FPS       frame cap; 0 = the game's own settings
//   JANUS_SHIFT_PERF      1: log frame times and each step's cost (testing)
//   JANUS_SHIFT_BARE      1: do nothing but that (testing); with PERF, a file
//                         BepInEx/janus_bare does the same while it exists
//   JANUS_SHIFT_SIZE      WxH: the tile's size, kept as the game's resolution
//   JANUS_SHIFT_DUMP      1: log menu graphics and pad input (debugging)
//   JANUS_UI_SCALE        > 1: enlarge the menus and HUD (UiFit.cs)
// The publisher's EULA screen, if the game shows it, is accepted (the
// owner's choice).
using System;
using BepInEx;
using BepInEx.Logging;
using BepInEx.Unity.IL2CPP;
using Steamworks;
using UnityEngine;

[BepInPlugin("janus.shiftatmidnight", "Janus split screen", "1.0.0")]
public class JanusShiftPlugin : BasePlugin
{
    internal static ManualLogSource Logger;

    public override void Load()
    {
        Logger = Log;
        AddComponent<JanusShiftBehaviour>();
    }
}

public class JanusShiftBehaviour : MonoBehaviour
{
    public JanusShiftBehaviour(IntPtr ptr) : base(ptr) { }

    static bool Env(string name, string value) => Environment.GetEnvironmentVariable(name) == value;

    readonly bool host = !Env("JANUS_SHIFT_ROLE", "join");
    readonly bool autoJoin = Env("JANUS_SHIFT_AUTOJOIN", "1");
    readonly bool autoReady = Env("JANUS_SHIFT_READY", "1");
    readonly bool voice = !Env("JANUS_SHIFT_VOICE", "0");

    float nextTick, nextInvite, nextReady;
    string lastScene = "";
    float languageSeen, eulaSeen, introNext, freshUntil, nextRare;
    bool menuSeen;
    readonly int fpsCap = int.TryParse(Environment.GetEnvironmentVariable("JANUS_SHIFT_FPS"), out var f) ? f : 0;
    int introStep;
    readonly bool skipIntro = Env("JANUS_SHIFT_SKIPINTRO", "1");
    UiFit fit;
    int wantW, wantH;
    float dumpAt;
    bool dumped;

    void Update()
    {
        if (perf) Measure();
        if (bare || benched) return;
        if (Env("JANUS_SHIFT_DUMP", "1")) LogPads();
        if (Time.unscaledTime < nextTick) return;
        nextTick = Time.unscaledTime + 0.5f;
        try { Tick(); }
        catch (Exception e) { JanusShiftPlugin.Logger.LogWarning(e.ToString()); nextTick += 5f; }
    }

    void Tick()
    {
        string scene = UnityEngine.SceneManagement.SceneManager.GetActiveScene().name;
        if (scene != lastScene)
        {
            JanusShiftPlugin.Logger.LogInfo("scene " + scene);
            lastScene = scene;
            languageSeen = 0f;
            eulaSeen = 0f;
            introStep = 0;
            introNext = 0f;
            freshUntil = Time.unscaledTime + 10f;
        }
        T("SkipLanguage");
        if (!menuSeen) SkipLanguage();
        T("AcceptEula");
        if (!menuSeen) AcceptEula();
        T("SkipIntro");
        if (skipIntro && !menuSeen) SkipIntro();
        if (scene == "MainMenu") menuSeen = true;
        // Whole-scene searches cost frames: often only just after a scene
        // loads, then rarely.
        bool fresh = Time.unscaledTime < freshUntil;
        bool rare = fresh || Time.unscaledTime >= nextRare;
        if (rare) nextRare = Time.unscaledTime + 5f;
        if (fit == null) fit = new UiFit();
        T("fit.Tick");
        fit.Tick(fresh);
        T("KeepSize");
        KeepSize();
        T("KeepInput");
        KeepInput();
        T("UsePad");
        UsePad(rare);
        T("CapFps");
        CapFps();
        T("TidyMenu");
        if (scene == "MainMenu") TidyMenu();
        if (scene == "MainMenu" && !dumped && Env("JANUS_SHIFT_DUMP", "1"))
        {
            if (dumpAt == 0f) dumpAt = Time.unscaledTime + 8f;
            else if (Time.unscaledTime > dumpAt) { dumped = true; Dump(); }
        }
        T("MuteMic");
        if (!voice) MuteMic(rare);
        T("Lobby");
        Lobby();
        T(null);
    }

    // Testing: JANUS_SHIFT_PERF=1 logs frame times and each step's cost every
    // 5 s; JANUS_SHIFT_BARE=1 does nothing else (the game without the mod).
    readonly bool perf = Env("JANUS_SHIFT_PERF", "1");
    readonly bool bare = Env("JANUS_SHIFT_BARE", "1");
    readonly System.Diagnostics.Stopwatch watch = new System.Diagnostics.Stopwatch();
    readonly System.Collections.Generic.Dictionary<string, double> cost = new System.Collections.Generic.Dictionary<string, double>();
    string step;
    float perfFrom, worst;
    bool benched;
    int frames, slow;

    void T(string next)
    {
        if (!perf) return;
        if (step != null)
        {
            double ms = watch.Elapsed.TotalMilliseconds;
            double old;
            if (!cost.TryGetValue(step, out old) || ms > old) cost[step] = ms;
        }
        step = next;
        watch.Restart();
    }

    void Measure()
    {
        float dt = Time.unscaledDeltaTime;
        frames++;
        if (dt > worst) worst = dt;
        if (dt > 0.028f) slow++;
        float now = Time.unscaledTime;
        if (now - perfFrom < 5f) return;
        bool was = benched;
        benched = System.IO.File.Exists(System.IO.Path.Combine(BepInEx.Paths.BepInExRootPath, "janus_bare"));
        var text = "perf" + (was ? " (mod off)" : "") + ": " + (frames / (now - perfFrom)).ToString("0.0") + " fps, worst " +
                   (worst * 1000f).ToString("0") + " ms, " + slow + " slow frames, scene " + lastScene + " |";
        foreach (var c in cost)
            if (c.Value >= 0.5) text += " " + c.Key + " " + c.Value.ToString("0.0") + "ms";
        JanusShiftPlugin.Logger.LogInfo(text);
        cost.Clear();
        perfFrom = now;
        frames = slow = 0;
        worst = 0f;
    }

    // The game runs uncapped. Its vsync would override the target, so it's off
    // (gamescope still presents whole frames). Set again each time: the
    // game's settings menu resets both.
    void CapFps()
    {
        if (fpsCap <= 0) return;
        QualitySettings.vSyncCount = 0;
        Application.targetFrameRate = fpsCap;
    }

    // The first-run language list (English stays; Settings has the others).
    void SkipLanguage()
    {
        var select = UnityEngine.Object.FindObjectOfType<LanguageSelect>();
        if (select == null) return;
        if (languageSeen == 0f) languageSeen = Time.unscaledTime;
        else if (Time.unscaledTime - languageSeen > 2f)
        {
            languageSeen = float.MaxValue;
            select.NextScene();
        }
    }

    // The publisher's EULA (scene KwaleeEULA), after the game's own 5 s wait.
    void AcceptEula()
    {
        var eula = UnityEngine.Object.FindObjectOfType<KwaleeEULA>();
        if (eula == null) return;
        if (eulaSeen == 0f) eulaSeen = Time.unscaledTime;
        else if (Time.unscaledTime - eulaSeen > 6f)
        {
            eulaSeen = float.MaxValue;
            JanusShiftPlugin.Logger.LogInfo("accepting the EULA");
            eula.OnEULAAccepted();
        }
    }

    // A new profile's story: a pet is picked and named (the game wants a
    // keyboard for the name), then the main menu.
    void SkipIntro()
    {
        var intro = UnityEngine.Object.FindObjectOfType<StartCutscene>();
        if (intro == null || Time.unscaledTime < introNext) return;
        if (introStep > 0 && introStep < 4)
            JanusShiftPlugin.Logger.LogInfo("intro step " + introStep);
        introNext = Time.unscaledTime + 1.5f;
        switch (introStep++)
        {
            case 1: intro.PickPet(0); break;
            case 2:
                string name = Environment.GetEnvironmentVariable("JANUS_SHIFT_PETNAME");
                if (string.IsNullOrEmpty(name)) name = "Buddy";
                if (intro.inputFieldTMP != null) intro.inputFieldTMP.text = name;
                intro.SetPetName();
                break;
            case 3: intro.EnterGame(); break;
        }
    }

    // The menus apply a saved resolution (the game's own list has no tile
    // sizes): put the window back at the tile's size.
    void KeepSize()
    {
        if (wantW == 0)
        {
            var size = (Environment.GetEnvironmentVariable("JANUS_SHIFT_SIZE") ?? "").Split('x');
            if (size.Length != 2 || !int.TryParse(size[0], out wantW) || !int.TryParse(size[1], out wantH))
                wantW = -1;
        }
        if (wantW > 0 && (Screen.width != wantW || Screen.height != wantH))
        {
            JanusShiftPlugin.Logger.LogInfo("resolution " + Screen.width + "x" + Screen.height + " -> " + wantW + "x" + wantH);
            Screen.SetResolution(wantW, wantH, FullScreenMode.Windowed);
        }
    }

    void Dump()
    {
        foreach (var g in UnityEngine.Object.FindObjectsOfType<UnityEngine.UI.Graphic>())
        {
            var t = g.transform;
            string path = t.name;
            for (var p = t.parent; p != null; p = p.parent) path = p.name + "/" + path;
            var image = g.TryCast<UnityEngine.UI.Image>();
            var text = g.TryCast<TMPro.TMP_Text>();
            JanusShiftPlugin.Logger.LogInfo("graphic " + path +
                (image != null ? " sprite=" + (image.sprite == null ? "none" : image.sprite.name) : "") +
                (text != null ? " text=" + text.text : "") + " alpha=" + g.color.a.ToString("0.00"));
        }
    }

    // Only one tile's window has the desktop's focus; Unity's Input System
    // drops controllers in an unfocused game by default.
    void KeepInput()
    {
        Application.runInBackground = true;
        var settings = UnityEngine.InputSystem.InputSystem.settings;
        if (settings.backgroundBehavior != UnityEngine.InputSystem.InputSettings.BackgroundBehavior.IgnoreFocus)
        {
            settings.backgroundBehavior = UnityEngine.InputSystem.InputSettings.BackgroundBehavior.IgnoreFocus;
            JanusShiftPlugin.Logger.LogInfo("controllers stay on without focus (focused: " + Application.isFocused + ")");
        }
    }

    // A game that hasn't had the desktop's focus stays on keyboard and mouse,
    // and its menus and player ignore the pad: put it on the pad.
    UnityEngine.InputSystem.PlayerInput[] inputs;
    Photon.Voice.Unity.Recorder[] recorders;

    // Searching the scene is slow: keep what was found, look again only while
    // the scene is new or once something found is gone.
    bool Stale<T>(T[] found, bool rare) where T : UnityEngine.Object
    {
        if (found == null || Time.unscaledTime < freshUntil) return rare;
        foreach (var o in found)
            if (o == null) return rare;
        return rare && found.Length == 0;
    }

    void UsePad(bool rare)
    {
        var pad = UnityEngine.InputSystem.Gamepad.current;
        if (pad == null) return;
        if (Stale(inputs, rare)) inputs = UnityEngine.Object.FindObjectsOfType<UnityEngine.InputSystem.PlayerInput>();
        if (inputs == null) return;
        foreach (var input in inputs)
        {
            if (input == null || !input.isActiveAndEnabled || !input.user.valid) continue;
            string scheme = input.currentControlScheme;
            input.neverAutoSwitchControlSchemes = true;
            if (scheme != null && scheme.IndexOf("pad", StringComparison.OrdinalIgnoreCase) >= 0) continue;
            var devices = new UnityEngine.InputSystem.InputDevice[] { pad };
            input.SwitchCurrentControlScheme(devices);
            JanusShiftPlugin.Logger.LogInfo("control scheme " + scheme + " -> " + input.currentControlScheme);
        }
    }

    string _pads;

    // Verbose runs: log what this game's pad is holding.
    void LogPads()
    {
        var pad = UnityEngine.InputSystem.Gamepad.current;
        if (pad == null) return;
        var held = "";
        if (pad.buttonSouth.isPressed) held += " a";
        if (pad.buttonEast.isPressed) held += " b";
        if (pad.leftShoulder.isPressed) held += " lb";
        if (pad.dpad.down.isPressed) held += " down";
        if (pad.leftStick.ReadValue().magnitude > 0.5f) held += " stick";
        if (held == _pads) return;
        _pads = held;
        var events = UnityEngine.EventSystems.EventSystem.current;
        var selected = events == null ? null : events.currentSelectedGameObject;
        JanusShiftPlugin.Logger.LogInfo("pad:" + held + " | focused " + Application.isFocused +
            " | menu focused " + (events != null && events.isFocused) +
            " | selected " + (selected == null ? "nothing" : selected.name));
    }

    // The Discord button would open a browser over the tiles (and covers the
    // save slots when enlarged); the menu's pet picture stays a white square
    // when it has no sprite.
    void TidyMenu()
    {
        var discord = GameObject.Find("Discord Button");
        if (discord != null) discord.SetActive(false);
        // in a tall tile the enlarged title runs into the version number
        var version = GameObject.Find("Version Text (TMP)");
        if (version != null && Screen.width < Screen.height) version.SetActive(false);
        var button = GameObject.Find("PetButton");
        if (button == null) return;
        var child = button.transform.Find("Image");
        var image = child == null ? null : child.GetComponent<UnityEngine.UI.Image>();
        if (image != null) image.enabled = image.sprite != null;
    }

    void MuteMic(bool rare)
    {
        if (Stale(recorders, rare)) recorders = UnityEngine.Object.FindObjectsOfType<Photon.Voice.Unity.Recorder>();
        if (recorders == null) return;
        foreach (var r in recorders)
            if (r != null && r.TransmitEnabled) r.TransmitEnabled = false;
    }

    void Lobby()
    {
        var ui = LobbyUIManager.Instance;
        if (ui == null || !SteamManager.Initialized) return;
        if (host) Invite();
        else if (autoReady) Ready();
    }

    // Everyone on this machine is a Steam friend (Janus's emulator) and accepts
    // invites by itself: invite whoever isn't in the lobby yet.
    void Invite()
    {
        if (!autoJoin || Time.unscaledTime < nextInvite) return;
        var platform = PlatformManager.Instance;
        if (platform == null || platform.isSoloMode()) return;
        ulong id = platform._lobbyID;
        if (id == 0) return;
        nextInvite = Time.unscaledTime + 8f;
        var lobby = new CSteamID(id);
        int members = SteamMatchmaking.GetNumLobbyMembers(lobby);
        int friends = SteamFriends.GetFriendCount(EFriendFlags.k_EFriendFlagImmediate);
        for (int i = 0; i < friends; i++)
        {
            CSteamID friend = SteamFriends.GetFriendByIndex(i, EFriendFlags.k_EFriendFlagImmediate);
            bool inside = false;
            for (int m = 0; m < members; m++)
                if (SteamMatchmaking.GetLobbyMemberByIndex(lobby, m).m_SteamID == friend.m_SteamID) inside = true;
            if (inside) continue;
            JanusShiftPlugin.Logger.LogInfo("inviting " + SteamFriends.GetFriendPersonaName(friend));
            SteamMatchmaking.InviteUserToLobby(lobby, friend);
        }
    }

    void Ready()
    {
        if (Time.unscaledTime < nextReady) return;
        foreach (var p in UnityEngine.Object.FindObjectsOfType<PlayerLobbyHandler>())
        {
            var obj = p.Object;
            if (obj == null || !obj.IsValid || p._CurrentPlayer != obj.Runner.LocalPlayer) continue;
            if (p._IsReady) continue;
            // the state comes back from the host: don't toggle twice
            nextReady = Time.unscaledTime + 4f;
            JanusShiftPlugin.Logger.LogInfo("ready");
            p.OnReadyButtonClicked();
        }
    }
}

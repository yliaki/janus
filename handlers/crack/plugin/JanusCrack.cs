// BepInEx 5 plugin for Janus (CRACK): get the split-screen players into one
// game without menus. Uses the game's own entry points only.
//
//  JANUS_CRACK_JOIN=<Steam ID of player 1>: whenever this instance is in the
//    main menu, look for player 1's Steam lobby (their "lobby" rich presence,
//    else the lobby list) and join it through SteamLobby.JoinLobby. Each lobby
//    is joined once, so a player who quits to the menu isn't pulled back until
//    player 1 starts a new game.
//  JANUS_CRACK_HOST=continue|story|incremental: the first time the main menu
//    is up, start a game through HostPanelController.StartSlot, as picking the
//    slot would. "continue" = the newest save of either mode (nothing without
//    one: the menu stays). "story"/"incremental" = that mode's newest save, or
//    a new game in slot 1.
using System;
using System.Collections.Generic;
using System.IO;
using BepInEx;
using Mirror;
using Steamworks;
using UnityEngine;

[BepInPlugin("janus.crack", "Janus split screen for CRACK", "1.0.0")]
public class JanusCrackPlugin : BaseUnityPlugin
{
    void Awake()
    {
        ulong host;
        ulong.TryParse(Environment.GetEnvironmentVariable("JANUS_CRACK_JOIN") ?? "", out host);
        string mode = Environment.GetEnvironmentVariable("JANUS_CRACK_HOST") ?? "";
        Logger.LogInfo("join=" + host + " host=" + mode);
        // Our own hidden object: some games destroy BepInEx's manager object.
        var go = new GameObject("JanusCrack") { hideFlags = HideFlags.HideAndDontSave };
        DontDestroyOnLoad(go);
        var d = go.AddComponent<JanusCrackDriver>();
        d.Host = host;
        d.Mode = mode;
        d.Log = Logger;
    }
}

public class JanusCrackDriver : MonoBehaviour
{
    public ulong Host;
    public string Mode;
    public BepInEx.Logging.ManualLogSource Log;

    float _next, _menuSince = -1f, _requested = -10f;
    bool _hosted, _waiting;
    readonly HashSet<ulong> _joined = new HashSet<ulong>();
    ulong _found;
    CallResult<LobbyMatchList_t> _list;
    GUIStyle _style;

    void Start() { Application.runInBackground = true; }

    void Update()
    {
        if (Time.unscaledTime < _next) return;
        _next = Time.unscaledTime + 0.5f;
        try { Tick(); }
        catch (Exception e) { Log.LogWarning(e.ToString()); _next = Time.unscaledTime + 5f; }
    }

    // The "mods detected" notice scales with the rest of the UI and then covers
    // menu buttons in a narrow tile: keep it at the game's own size.
    readonly HashSet<int> _shrunk = new HashSet<int>();

    void ShrinkNotice()
    {
        float scale;
        if (!float.TryParse(Environment.GetEnvironmentVariable("JANUS_UI_SCALE") ?? "",
                System.Globalization.NumberStyles.Float,
                System.Globalization.CultureInfo.InvariantCulture, out scale) || scale <= 1f)
            return;
        foreach (var n in FindObjectsByType<ModdedNotice>(FindObjectsSortMode.None))
        {
            var field = typeof(ModdedNotice).GetField("_text",
                System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);
            var text = field == null ? null : field.GetValue(n) as TMPro.TMP_Text;
            if (text == null || !_shrunk.Add(text.GetInstanceID())) continue;
            text.enableAutoSizing = false;
            text.fontSize /= scale;
        }
    }

    void Tick()
    {
        ShrinkNotice();
        _waiting = false;
        var lobby = SteamLobby.instance;
        if (!MainMenuController.HasRevealed || lobby == null || !SteamManager.Initialized
            || FindAnyObjectByType<MainMenuController>() == null
            || NetworkClient.active || NetworkServer.active || lobby.isConnecting)
        {
            _menuSince = -1f;
            return;
        }
        if (_menuSince < 0f) _menuSince = Time.unscaledTime;
        if (Time.unscaledTime - _menuSince < 1.5f) return;

        if (Mode.Length > 0 && !_hosted) { _hosted = true; AutoHost(); return; }
        if (Host == 0 || SteamUser.GetSteamID().m_SteamID == Host) return;

        var id = new CSteamID(Host);
        SteamFriends.RequestFriendRichPresence(id);
        ulong found;
        if (!ulong.TryParse(SteamFriends.GetFriendRichPresence(id, "lobby"), out found) || found == 0)
        {
            found = _found;
            if (Time.unscaledTime - _requested > 3f)
            {
                _requested = Time.unscaledTime;
                if (_list == null) _list = CallResult<LobbyMatchList_t>.Create(OnList);
                _list.Set(SteamMatchmaking.RequestLobbyList());
            }
        }
        _waiting = true;
        if (found == 0 || _joined.Contains(found)) return;
        var l = new CSteamID(found);
        // The host publishes its data right after creating the lobby.
        if (SteamMatchmaking.GetLobbyData(l, "HostAddress").Length == 0
            || SteamLobby.HeartbeatAge(l) < 0)
        {
            SteamMatchmaking.RequestLobbyData(l);
            return;
        }
        if (SteamLobby.HeartbeatAge(l) > SteamLobby.HeartbeatStaleSeconds) return;
        Log.LogInfo("joining player 1's lobby " + found);
        _joined.Add(found);
        _waiting = false;
        lobby.JoinLobby(l);
    }

    void OnList(LobbyMatchList_t r, bool failed)
    {
        _found = 0;
        if (failed) return;
        for (int i = 0; i < r.m_nLobbiesMatching; i++)
        {
            var l = SteamMatchmaking.GetLobbyByIndex(i);
            if (SteamMatchmaking.GetLobbyData(l, "HostAddress") == Host.ToString())
                _found = l.m_SteamID;
        }
    }

    void AutoHost()
    {
        bool found = false, incremental = false;
        int slot = 0;
        DateTime newest = DateTime.MinValue;
        for (int m = 0; m < 2; m++)
        {
            if ((Mode == "story" && m == 1) || (Mode == "incremental" && m == 0)) continue;
            for (int s = 0; s < SaveSlots.SlotCount; s++)
            {
                string p = Path.Combine(Application.persistentDataPath,
                    (m == 1 ? "incremental_slot" : "world_slot") + s + ".json");
                if (!File.Exists(p) || File.GetLastWriteTimeUtc(p) <= newest) continue;
                newest = File.GetLastWriteTimeUtc(p);
                slot = s; incremental = m == 1; found = true;
            }
        }
        if (!found)
        {
            if (Mode == "continue") { Log.LogInfo("no save to continue: menu left to the player"); return; }
            incremental = Mode == "incremental";
        }
        Log.LogInfo("hosting " + (incremental ? "incremental" : "story") + " slot " + slot);
        HostPanelController.StartSlot(incremental ? GameModeKind.Incremental : GameModeKind.Story, slot);
    }

    void OnGUI()
    {
        if (!_waiting || Host == 0) return;
        float u = Mathf.Min(Screen.height, Screen.width * 9f / 16f) / 540f;
        if (_style == null)
            _style = new GUIStyle(GUI.skin.box) { alignment = TextAnchor.MiddleCenter, wordWrap = true };
        _style.fontSize = Mathf.RoundToInt(20 * u);
        _style.normal.textColor = Color.white;
        float w = 560 * u, h = 40 * u;
        GUI.Box(new Rect((Screen.width - w) / 2, 8 * u, w, h),
                "Joining player 1 as soon as their game starts...", _style);
    }
}

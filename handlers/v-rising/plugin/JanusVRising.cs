// JanusVRising: a BepInEx 6 (IL2CPP) plugin that gets a split-screen session of
// V Rising into one world without menus. Loaded into every player's game (never
// into the server the host's game starts). Everything it does is told by
// environment variables from handler.js:
//
//   JANUS_VR_ROLE      "host" (player 1), "join" (the others), unset = leave alone
//   JANUS_VR_PORT      loopback TCP port on which the host's game tells the others
//                      where its world is
//   JANUS_VR_CONTINUE  "1": the host continues its newest world by itself
//   JANUS_VR_TOGETHER  "1": everyone in the host's copy of the starting area
//   JANUS_VR_SKIP      "1": new vampires go through the starting area at once
//   JANUS_VR_CLAN      "1": everyone in the host's clan
//   JANUS_VR_NAME      name offered for a new character
//   JANUS_VR_HOSTNAME  the host's name, for the message the others see
//   JANUS_UI_SCALE     >1 or with JANUS_SIZE_FILE: load janus_uiscale.dll beside us
//
// Host: main menu -> HostGame(newest save), or the Private Game screen when there
// is none yet. Once its client is in the server, the loopback port answers
// "ready <n> <game port> <base64 password or -> <graveyard or ->", n counting the
// worlds it started (graveyard: see StartArea).
// Others: poll that port and join 127.0.0.1:<game port> with the game's own
// GameHelper.LaunchGame. Someone who goes back to the main menu isn't pulled in
// again until the host starts a world again (X there rejoins).
//
// The Epic Online Services login is skipped: it can only fail for Janus's local
// Steam identities (the game retries for ever), and nothing here needs it: hosting
// and joining by IP don't use it.
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using BepInEx;
using BepInEx.Logging;
using BepInEx.Unity.IL2CPP;
using HarmonyLib;
using Il2CppInterop.Runtime;
using ProjectM;
using ProjectM.Auth;
using ProjectM.UI;
using Stunlock.Network;
using TMPro;
using Unity.Entities;
using UnityEngine;
using UnityEngine.InputSystem;

[BepInPlugin("janus.vrising", "Janus split screen for V Rising", "1.0.0")]
public class JanusVRising : BasePlugin
{
    internal static ManualLogSource L;
    internal static string Role, HostName, CharName;
    internal static int Port;
    internal static bool AutoContinue;

    internal static string Env(string k) { return Environment.GetEnvironmentVariable(k) ?? ""; }

    public override void Load()
    {
        L = Log;
        Role = Env("JANUS_VR_ROLE");
        HostName = Env("JANUS_VR_HOSTNAME");
        CharName = Env("JANUS_VR_NAME");
        int.TryParse(Env("JANUS_VR_PORT"), out Port);
        AutoContinue = Env("JANUS_VR_CONTINUE") == "1";
        if (Env("JANUS_UI_SCALE") != "") LoadUiScale();
        foreach (var t in new[] { typeof(MenuPatch), typeof(PlayMenuPatch), typeof(ClientPatch),
                                  typeof(EosPatch), typeof(IntroPatch), typeof(NamePatch), typeof(AgeNoticePatch),
                                  typeof(ClanPatch), typeof(HostPagePatch) })
        {
            // One by one: a game update that renames something costs only that part.
            try { new Harmony("janus.vrising." + t.Name).PatchAll(t); }
            catch (Exception e) { L.LogError(t.Name + ": " + e.Message); }
        }
        if (Role == "host") Link.Serve(Port);
        else if (Role == "join") Link.Poll(Port);
        L.LogInfo("role '" + Role + "', port " + Port);
    }

    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr LoadLibraryW(string path);

    static void LoadUiScale()
    {
        string dll = Path.Combine(Path.GetDirectoryName(typeof(JanusVRising).Assembly.Location),
                                  "janus_uiscale.dll");
        if (LoadLibraryW(dll) == IntPtr.Zero)
            L.LogError("could not load " + dll + " (error " + Marshal.GetLastWin32Error() + ")");
    }
}

// The loopback line between the games.
static class Link
{
    internal static volatile string State = "menu";      // host: what to answer
    internal static volatile string Seen = "";           // others: the last answer ("" = no host)

    internal static void Serve(int port)
    {
        var t = new Thread(() =>
        {
            while (true)
            {
                TcpListener l = null;
                try
                {
                    l = new TcpListener(IPAddress.Loopback, port);
                    l.Start();
                    while (true)
                        using (var c = l.AcceptTcpClient())
                        {
                            var b = Encoding.ASCII.GetBytes(State + "\n");
                            c.GetStream().Write(b, 0, b.Length);
                        }
                }
                catch (Exception e) { JanusVRising.L.LogWarning("link: " + e.Message); }
                try { if (l != null) l.Stop(); } catch (Exception) { }
                Thread.Sleep(2000);
            }
        });
        t.IsBackground = true;
        t.Start();
    }

    internal static void Poll(int port)
    {
        var t = new Thread(() =>
        {
            while (true)
            {
                try
                {
                    using (var c = new TcpClient())
                    {
                        c.ReceiveTimeout = 2000;
                        c.Connect(IPAddress.Loopback, port);
                        using (var r = new StreamReader(c.GetStream(), Encoding.ASCII))
                            Seen = r.ReadLine() ?? "";
                    }
                }
                catch (Exception) { Seen = ""; }
                Thread.Sleep(1000);
            }
        });
        t.IsBackground = true;
        t.Start();
    }
}

// The window follows its tile when players join or leave: Janus writes the new size
// into $JANUS_SIZE_FILE ("WxH", a Unix path).
static class Tile
{
    static float _next;
    static string _file;

    internal static void Tick()
    {
        float now = Time.unscaledTime;
        if (now < _next) return;
        _next = now + 1f;
        if (_file == null)
            _file = JanusVRising.Env("JANUS_RESIZE") == "1" && JanusVRising.Env("JANUS_SIZE_FILE") != ""
                ? "Z:" + JanusVRising.Env("JANUS_SIZE_FILE").Replace('/', '\\') : "";
        if (_file == "" || !File.Exists(_file)) return;
        string[] f;
        try { f = File.ReadAllText(_file).Trim().Split('x'); }
        catch (IOException) { return; }
        int w, h;
        if (f.Length != 2 || !int.TryParse(f[0], out w) || !int.TryParse(f[1], out h)) return;
        if (w < 320 || h < 240 || (w == Screen.width && h == Screen.height)) return;
        JanusVRising.L.LogInfo("tile " + Screen.width + "x" + Screen.height + " -> " + w + "x" + h);
        Screen.SetResolution(w, h, FullScreenMode.Windowed);
        _next = now + 3f;
    }
}

// Line of text over the main menu, in the game's font.
static class Banner
{
    static GameObject _go;
    static TextMeshProUGUI _text;

    internal static void Show(string s)
    {
        if (string.IsNullOrEmpty(s))
        {
            if (_go != null) _go.SetActive(false);
            return;
        }
        if (_go == null && !Create()) return;
        if (!_go.activeSelf) _go.SetActive(true);
        if (_text.text != s) _text.text = s;
    }

    static bool Create()
    {
        TMP_FontAsset font = null;
        foreach (var t in Resources.FindObjectsOfTypeAll<TextMeshProUGUI>())
            if (t.font != null) { font = t.font; break; }
        if (font == null) return false;
        _go = new GameObject("JanusBanner");
        var canvas = _go.AddComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 30000;
        var tgo = new GameObject("Text");
        tgo.transform.SetParent(_go.transform, false);
        _text = tgo.AddComponent<TextMeshProUGUI>();
        _text.font = font;
        _text.fontSize = Mathf.Clamp(Mathf.Min(Screen.height, Screen.width * 9f / 16f) / 22f, 20f, 40f);
        _text.alignment = TextAlignmentOptions.Center;
        _text.raycastTarget = false;
        var rt = _text.rectTransform;
        rt.anchorMin = new Vector2(0.05f, 0f);
        rt.anchorMax = new Vector2(0.95f, 0f);
        rt.pivot = new Vector2(0.5f, 0f);
        rt.sizeDelta = new Vector2(0f, _text.fontSize * 3f);
        rt.anchoredPosition = new Vector2(0f, Screen.height * 0.09f);
        return true;
    }
}

// The main menu's home page, every frame while it's open.
[HarmonyPatch(typeof(MainMenuNewView), "Update")]
static class MenuPatch
{
    const float Delay = 4f;             // host: time to press B before the world starts
    static float _since = -1f;
    static int _lastFrame;
    static bool _hostDone;
    internal static bool OpenHostPage;

    static int _joined;                 // the host's world (its number) last joined
    static int _tries;
    static float _nextTry;

    static bool Pressed(bool x)
    {
        var p = Gamepad.current;
        return p != null && (x ? p.buttonWest.wasPressedThisFrame : p.buttonEast.wasPressedThisFrame);
    }

    static void Postfix(MainMenuNewView __instance)
    {
        try
        {
            Tile.Tick();
            float now = Time.unscaledTime;
            if (_since < 0f || Time.frameCount - _lastFrame > 5) _since = now;   // (re)opened
            _lastFrame = Time.frameCount;
            if (JanusVRising.Role == "host") Host(__instance, now);
            else if (JanusVRising.Role == "join") Join(now);
        }
        catch (Exception e)
        {
            JanusVRising.L.LogError("menu: " + e);
            JanusVRising.Role = "";
            Banner.Show(null);
        }
    }

    static void Host(MainMenuNewView view, float now)
    {
        Link.State = "menu";
        // Once per start: whoever comes back to the menu wants the menu.
        if (_hostDone || !JanusVRising.AutoContinue) { Banner.Show(null); return; }
        if (now - _since < 1f) return;
        SaveFileData save = Newest(view);
        if (save == null)
        {
            _hostDone = true;
            OpenHostPage = true;
            JanusVRising.L.LogInfo("no world yet: opening Private Game");
            view.PlayButton_OnClick();
            return;
        }
        if (Pressed(false))
        {
            _hostDone = true;
            Banner.Show(null);
            return;
        }
        float left = Delay - (now - _since - 1f);
        if (left > 0f)
        {
            Banner.Show("Continuing \"" + WorldName(save) + "\" in " + Mathf.CeilToInt(left) +
                        "\nB: choose another world");
            return;
        }
        _hostDone = true;
        Banner.Show(null);
        JanusVRising.L.LogInfo("continuing " + save.SessionId);
        view.HostGame(save);
    }

    static string WorldName(SaveFileData s)
    {
        var h = s.HostSettings;
        return h != null && !string.IsNullOrEmpty(h.Name) ? h.Name : "last world";
    }

    static SaveFileData Newest(MainMenuNewView view)
    {
        var sys = view._SteamPlatformSystem ?? PlatformSystemBase.GetSystem();
        var all = ServerRuntimeSettings.GetServersWithSaves(sys.UserID, new Il2CppSystem.Nullable_Unboxed<int>());
        SaveFileData best = null;
        if (all == null) return null;
        for (int i = 0; i < all.Count; i++)
        {
            var s = all[i];
            if (s.Corrupt || s.IsLegacySaveFile) continue;
            if (best == null || s.Time.Ticks > best.Time.Ticks) best = s;
        }
        return best;
    }

    static void Join(float now)
    {
        string who = JanusVRising.HostName == "" ? "Player 1" : JanusVRising.HostName;
        var f = Link.Seen.Split(' ');
        if (f[0] != "ready" || f.Length < 3)
        {
            Banner.Show(f[0] == "loading" ? who + "'s world is loading, you join it in a moment..."
                                          : "Waiting for " + who + " to start the world...");
            return;
        }
        int n = int.Parse(f[1]);
        if (n != _joined) { _tries = 0; }
        else if (ClientPatch.Played || _tries >= 5)
        {
            Banner.Show("X: join " + who + "'s world");
            if (!Pressed(true)) return;
            _tries = 0;
            _nextTry = 0f;
        }
        Banner.Show("Joining " + who + "'s world...");
        if (now - _since < 1f || now < _nextTry) return;
        _joined = n;
        _tries++;
        _nextTry = now + 10f;
        ClientPatch.Played = false;
        string pw = f.Length > 3 && f[3] != "-" ? Encoding.UTF8.GetString(Convert.FromBase64String(f[3])) : "";
        JanusVRising.L.LogInfo("joining 127.0.0.1:" + f[2] + " (try " + _tries + ")");
        var g = new GameConnect();
        g.ConnectAddress = ConnectAddress.CreateSteamIPv4("127.0.0.1", ushort.Parse(f[2]));
        g.CreateClient = true;
        if (pw != "") g.ConnectPassword = new Unity.Collections.FixedString128Bytes(pw);
        Banner.Show(null);
        GameHelper.LaunchGame(g);
    }
}

// Play -> "Private Game" for the host who has no world yet.
[HarmonyPatch(typeof(PlayMenuView), "Update")]
static class PlayMenuPatch
{
    static void Postfix(PlayMenuView __instance)
    {
        if (!MenuPatch.OpenHostPage) return;
        MenuPatch.OpenHostPage = false;
        try { __instance.OnButtonClick_Host(); }
        catch (Exception e) { JanusVRising.L.LogError("host page: " + e.Message); }
    }
}

// The network client: tells the others when the host's world can be joined.
[HarmonyPatch(typeof(ClientBootstrapSystem), "OnUpdate")]
static class ClientPatch
{
    // Got into the world last joined. Back at the main menu after that = left it (the
    // game drops its network client before it says why).
    internal static bool Played;
    static ClientConnectState _last = ClientConnectState.None;
    static ClientState _state;
    static int _worlds;

    static bool Up(ClientConnectState s)
    {
        return s == ClientConnectState.ConnectedWaitingForLoad || s == ClientConnectState.Connected;
    }

    static void Postfix(ClientBootstrapSystem __instance)
    {
        try
        {
            Tile.Tick();
            ClanPanel.Tick();
            StartArea.Tick();
            var st = __instance.ConnectionStatus;
            var cs = __instance.ClientState;
            if (st == _last && cs == _state) return;
            JanusVRising.L.LogInfo("client " + cs + ", connection " + st);
            bool ran = _state == ClientState.Running;
            _last = st;
            _state = cs;
            if (Up(st)) Banner.Show(null);
            if (cs == ClientState.Running) Played = true;
            if (JanusVRising.Role != "host") return;
            // Only once the host's world has finished loading: two games loading
            // next to the server need several GB more than two that play.
            if (Up(st) && cs == ClientState.Running && !ran)
            {
                var d = __instance.LastConnectionData;
                var a = d.ConnectAddress;
                string pw = d.Password ?? "";
                Link.State = "ready " + (++_worlds) + " " + a.Port + " " +
                             (pw == "" ? "-" : Convert.ToBase64String(Encoding.UTF8.GetBytes(pw)));
                JanusVRising.L.LogInfo("world " + _worlds + " on port " + a.Port);
            }
            else if (!Up(st)) Link.State = "menu";
            else if (cs != ClientState.Running) Link.State = "loading";
        }
        catch (Exception e) { JanusVRising.L.LogError("client: " + e.Message); }
    }
}

// The clan's names and health bars hang at a fixed distance from the top, so in a
// low window they lie on the player's own health orb: lift them above it.
static class ClanPanel
{
    const float OrbTop = 272f;          // in the HUD's 1920x1080 units, from the bottom
    static PlayerListOverlay _panel;
    static float _next, _lift;

    internal static void Tick()
    {
        float now = Time.unscaledTime;
        if (now < _next) return;
        _next = now + 0.5f;
        if (_panel == null)
        {
            _next = now + 2f;
            _lift = 0f;
            _panel = UnityEngine.Object.FindObjectOfType<PlayerListOverlay>();
            return;
        }
        var t = _panel.transform.Cast<RectTransform>();
        float scale = t.lossyScale.y;
        if (scale <= 0f || t.rect.height < 1f || !_panel.gameObject.activeInHierarchy) return;
        float bottom = (t.position.y + t.rect.yMin * scale) / scale - _lift;
        float lift = Mathf.Max(0f, OrbTop - bottom);
        if (Mathf.Abs(lift - _lift) < 1f) return;
        t.anchoredPosition = new Vector2(t.anchoredPosition.x, t.anchoredPosition.y + lift - _lift);
        _lift = lift;
        JanusVRising.L.LogInfo("clan panel raised by " + lift);
    }
}

[HarmonyPatch(typeof(EOSPlatformSystem), "TickLoginReattemptLogic")]
static class EosPatch
{
    static bool Prefix() { return JanusVRising.Role == ""; }
}

// The start-up video.
[HarmonyPatch(typeof(StartGameLoadMenuView), "Update")]
static class IntroPatch
{
    static void Prefix(StartGameLoadMenuView __instance)
    {
        var v = __instance.VideoPlayer;
        if (v != null && v.isPlaying) v.Stop();
    }
}

// Character creation: the player's own name instead of a random one. The popup is a
// generic one, filled in right after Show(): ours goes in a few frames later.
[HarmonyPatch(typeof(GenericTextInputPopup))]
static class NamePatch
{
    static int _frames;

    [HarmonyPatch("Show"), HarmonyPostfix]
    static void Show()
    {
        _frames = JanusVRising.CharName != ""
                  && UnityEngine.Object.FindObjectOfType<CharacterCreationMenu>() != null ? 3 : 0;
    }

    [HarmonyPatch("Update"), HarmonyPostfix]
    static void Update(GenericTextInputPopup __instance)
    {
        if (_frames <= 0 || --_frames > 0 || __instance.InputField == null) return;
        JanusVRising.L.LogInfo("name: " + JanusVRising.CharName);
        __instance.InputField.text = JanusVRising.CharName;
    }
}

// handler.js marks every player as not of age for chat and voice (nobody asks for
// a date of birth, and both are off); the loading screen's notice about it says
// nothing to a couch.
[HarmonyPatch(typeof(ConnectingView), "Update")]
static class AgeNoticePatch
{
    static void Postfix(ConnectingView __instance)
    {
        var r = __instance.AgeGatedRect;
        if (r != null && r.gameObject.activeSelf) r.gameObject.SetActive(false);
    }
}

// The local player in the world: CommonClientDataSystem._SingletonData.LocalUser, by
// address: the interop's "ref LocalUser" doesn't point there. Offsets looked up by
// name, so a game update can't shift them.
static class LocalUser
{
    internal const int Header = 16;     // a struct's offsets count the object header of its boxed form
    internal static P2PClanAutoJoinSystem System;       // a system of the world that knows the rest
    internal static int ClanAt, FirstAt, AdminAt;
    static int _userAt, _charAt, _posAt;

    internal static int Offset<T>(string field)
    {
        IntPtr f = IL2CPP.GetIl2CppField(Il2CppClassPointerStore<T>.NativeClassPtr, field);
        if (f == IntPtr.Zero) throw new MissingFieldException(typeof(T).Name, field);
        return (int)IL2CPP.il2cpp_field_get_offset(f);
    }

    internal static void Found(P2PClanAutoJoinSystem s)
    {
        System = null;
        try
        {
            int u = Offset<CommonClientDataSystem>("_SingletonData") + Offset<CommonClientData>("LocalUser") - 2 * Header;
            ClanAt = u + Offset<CommonClientData.LocalUserData>("ClanEntity");
            _userAt = u + Offset<CommonClientData.LocalUserData>("UserEntity");
            _charAt = u + Offset<CommonClientData.LocalUserData>("CharacterEntity");
            _posAt = u + Offset<CommonClientData.LocalUserData>("CharacterPosition");
            FirstAt = u + Offset<CommonClientData.LocalUserData>("User")
                      + Offset<ProjectM.Network.User>("FirstTimeConnected") - Header;
            AdminAt = u + Offset<CommonClientData.LocalUserData>("User") + Offset<ProjectM.Network.User>("IsAdmin") - Header;
            System = s;
        }
        catch (Exception e) { JanusVRising.L.LogError("local user: " + e.Message); }
    }

    internal static IntPtr Data
    {
        get
        {
            var c = System == null ? null : System._CommonClientDataSystem;
            return c == null ? IntPtr.Zero : c.Pointer;
        }
    }

    static Entity EntityAt(int at)
    {
        return new Entity { Index = Marshal.ReadInt32(Data, at), Version = Marshal.ReadInt32(Data, at + 4) };
    }

    internal static Entity User { get { return EntityAt(_userAt); } }
    internal static Entity Character { get { return EntityAt(_charAt); } }
    internal static unsafe Vector3 Position { get { return *(Vector3*)(Data + _posAt); } }
}

// A new vampire wakes in a crypt whose door leads to a graveyard, whose gate leads to
// the world everyone shares. There is a row of copies of both, crypt i at x = -2609 +
// 160 i and its graveyard at x = -1190 + 320 i (measured on 1.1.13), and the server picks
// one for each new vampire, not always the same for all. The host's game tells the others which copy it is
// in, and whoever is in another one is moved to the same spot in the host's.
// Skipping: at the crypt's door, then at the graveyard's gate right away, with what a
// player finds on the way; the doors stay the game's own, so it knows they were used.
// Both use the game's debug events, which only an admin may send: handler.js puts the
// session's players on the server's admin list, and they are admins only meanwhile.
static class StartArea
{
    const float CryptX = -2609f, CryptStep = 160f, FieldX = -1190f, FieldStep = 320f;
    const int None = int.MinValue, First = -32, Last = 64;
    // What a run through the graveyard brings: enough for its crafting quests.
    static readonly string[] Finds = { "Item_Ingredient_Bone:150", "Item_Ingredient_Plant_PlantFiber:140",
                                       "Item_Ingredient_Stone:40", "Item_Ingredient_Wood_Standard:20" };
    static float _next;
    static string _told = "-";
    static int _character;
    static Vector3 _woke;
    static bool _atDoor, _atGate, _given, _admin;

    // Which copy, or None; field = in the graveyard, not in the crypt.
    static int Where(Vector3 p, out bool field)
    {
        field = p.z > -3010f && p.z < -2845f;
        bool crypt = p.z > -3200f && p.z < -3050f;
        if (!field && !crypt) return None;
        float i = field ? (p.x - FieldX) / FieldStep : (p.x - CryptX) / CryptStep;
        int n = Mathf.RoundToInt(i);
        return n < First || n > Last || Mathf.Abs(i - n) > 0.35f ? None : n;
    }

    internal static void Tick()
    {
        float now = Time.unscaledTime;
        if (now < _next || JanusVRising.Role == "") return;
        _next = now + 0.5f;
        if (LocalUser.Data == IntPtr.Zero || LocalUser.Character.Index == 0) return;
        var p = LocalUser.Position;
        if (p == Vector3.zero) return;
        bool field;
        int at = Where(p, out field);
        if (JanusVRising.Role == "host") Tell(at == None ? "-" : at.ToString());
        if (at == None)
        {
            if (_admin) Admin(false);
            return;
        }
        if (_character != LocalUser.Character.Index)
        {
            _character = LocalUser.Character.Index;
            _woke = p;
            _atDoor = _atGate = _given = false;
        }
        // Climbing out of the coffin moves by 3 and undoes a move: wait for the first steps.
        if (!field && new Vector2(p.x - _woke.x, p.z - _woke.z).magnitude < 3.5f) return;

        int to = at;
        if (JanusVRising.Role == "join" && JanusVRising.Env("JANUS_VR_TOGETHER") == "1")
        {
            var f = Link.Seen.Split(' ');
            int host;
            if (f.Length > 4 && int.TryParse(f[4], out host)) to = host;
        }
        var door = new Vector3(CryptX + 0.5f + to * CryptStep, 10f, -3075f);
        var gate = new Vector3(FieldX - 9.6f + to * FieldStep, 5f, -2866f);
        if (to == at)
        {
            if (!field && (p - door).magnitude < 6f) _atDoor = true;
            if (field && (p - gate).magnitude < 6f) _atGate = true;
        }
        bool skip = JanusVRising.Env("JANUS_VR_SKIP") == "1" && !(field ? _atGate : _atDoor);
        if (to == at && !skip)
        {
            if (_admin) Admin(false);
            return;
        }
        if (Marshal.ReadByte(LocalUser.Data, LocalUser.AdminAt) == 0)
        {
            Admin(true);
            return;
        }
        var goal = new Vector3(p.x + (to - at) * (field ? FieldStep : CryptStep), p.y, p.z);
        if (skip)
        {
            goal = field ? gate : door;
            if (field && !_given)
            {
                _given = true;
                foreach (var x in Finds) Give(x.Split(':')[0], int.Parse(x.Split(':')[1]));
            }
        }
        JanusVRising.L.LogInfo("start area: copy " + at + (field ? " graveyard" : " crypt") + " -> copy " + to + ", " + goal);
        var ev = new ProjectM.Network.PlayerTeleportDebugEvent();
        ev.Target = ProjectM.Network.PlayerTeleportDebugEvent.TeleportTarget.Self;
        ev.Position = new Unity.Mathematics.float3(goal.x, goal.y, goal.z);
        Send(ev, NetworkEvents.EventId_PlayerTeleportDebugEvent);
        _next = now + 3f;       // again if it didn't take
    }

    static void Admin(bool on)
    {
        _admin = on;
        _next = Time.unscaledTime + 1.5f;
        JanusVRising.L.LogInfo("start area: admin " + (on ? "on" : "off"));
        if (on) Send(new ProjectM.Network.AdminAuthEvent(), NetworkEvents.EventId_AdminAuthEvent, true);
        else Send(new ProjectM.Network.DeauthAdminEvent(), NetworkEvents.EventId_DeauthAdminEvent, true);
    }

    static void Tell(string copy)
    {
        var s = Link.State.Split(' ');
        if (s[0] != "ready" || (s.Length > 4 && s[4] == copy)) return;
        Link.State = s[0] + " " + s[1] + " " + s[2] + " " + s[3] + " " + copy;
        if (copy != _told) JanusVRising.L.LogInfo("start area: in copy " + copy);
        _told = copy;
    }

    static void Give(string item, int amount)
    {
        var names = LocalUser.System.World.GetExistingSystemManaged<PrefabCollectionSystem>()._SpawnableNameToPrefabGuidDictionary;
        if (!names.ContainsKey(item)) { JanusVRising.L.LogWarning("no item " + item); return; }
        var ev = new ProjectM.Network.GiveDebugEvent();
        ev.PrefabGuid = names[item];
        ev.Amount = amount;
        Send(ev, NetworkEvents.EventId_GiveDebugEvent);
    }

    // An event of the local player to the server.
    static unsafe void Send<T>(T ev, int id, bool empty = false) where T : unmanaged
    {
        var em = LocalUser.System.EntityManager;
        var types = new Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppStructArray<ComponentType>(4);
        types[0] = ComponentType.ReadWrite(Il2CppType.Of<ProjectM.Network.FromCharacter>());
        types[1] = ComponentType.ReadWrite(Il2CppType.Of<ProjectM.Network.NetworkEventType>());
        types[2] = ComponentType.ReadWrite(Il2CppType.Of<ProjectM.Network.SendNetworkEventTag>());
        types[3] = ComponentType.ReadWrite(Il2CppType.Of<T>());
        var e = em.CreateEntity(types);
        *(ProjectM.Network.FromCharacter*)em.GetComponentDataRawRW(e, types[0].TypeIndex) =
            new ProjectM.Network.FromCharacter { User = LocalUser.User, Character = LocalUser.Character };
        *(ProjectM.Network.NetworkEventType*)em.GetComponentDataRawRW(e, types[1].TypeIndex) =
            new ProjectM.Network.NetworkEventType { EventId = id, IsDebugEvent = !empty, IsAdminEvent = false };
        if (!empty) *(T*)em.GetComponentDataRawRW(e, types[3].TypeIndex) = ev;
    }
}

// The game has a system that puts the players of a private game into one clan (the
// host makes it and invites whoever is there, the others accept), switched off in
// this build at the end of its OnCreate. It also only acts in the session in which a
// character is new (FirstTimeConnected, in the local user's data and in the event
// about somebody connecting), which would leave out everyone who joins a world
// later: both read true for it. The user's is put back for the rest of the game.
[HarmonyPatch(typeof(P2PClanAutoJoinSystem))]
static class ClanPatch
{
    static bool _logged;
    static byte _was;

    [HarmonyPatch("OnCreate"), HarmonyPostfix]
    static void Create(P2PClanAutoJoinSystem __instance)
    {
        LocalUser.Found(__instance);
        if (JanusVRising.Env("JANUS_VR_CLAN") != "1" || JanusVRising.Role == "" || LocalUser.System == null) return;
        __instance._IsHost = JanusVRising.Role == "host";
        __instance._IsSinglePlayer = false;
        __instance.Enabled = true;
        _logged = false;
    }

    [HarmonyPatch("OnUpdate"), HarmonyPrefix]
    static void Before(P2PClanAutoJoinSystem __instance)
    {
        IntPtr u = LocalUser.Data;
        if (u == IntPtr.Zero) return;
        _was = Marshal.ReadByte(u, LocalUser.FirstAt);
        Marshal.WriteByte(u, LocalUser.FirstAt, 1);
        if (__instance._IsHost) MarkConnecting(__instance);
        if (_logged || Marshal.ReadInt32(u, LocalUser.ClanAt) == 0) return;
        _logged = true;
        JanusVRising.L.LogInfo("in a clan");
    }

    // The events of this frame (UserConnectedServerEvent.Data.FirstTimeConnected).
    static unsafe void MarkConnecting(P2PClanAutoJoinSystem s)
    {
        var q = s._ConnectedQuery;
        if (q.IsEmptyIgnoreFilter) return;
        int at = LocalUser.Offset<UserInfoElement_ServerToClient>("FirstTimeConnected") - LocalUser.Header;
        var type = TypeManager.GetTypeIndex(Il2CppType.Of<ProjectM.Network.UserConnectedServerEvent>());
        var em = s.EntityManager;
        var all = q.ToEntityArray(Unity.Collections.Allocator.Temp);
        for (int i = 0; i < all.Length; i++)
            ((byte*)em.GetComponentDataRawRW(all[i], type))[at] = 1;
        JanusVRising.L.LogInfo(all.Length + " connected: will be invited into the clan (flag at " + at + ")");
        all.Dispose();
    }

    [HarmonyPatch("OnUpdate"), HarmonyPostfix]
    static void After(P2PClanAutoJoinSystem __instance)
    {
        IntPtr u = LocalUser.Data;
        if (u != IntPtr.Zero) Marshal.WriteByte(u, LocalUser.FirstAt, _was);
    }
}

// The "Private Game" page hangs its cards and text fields from the middle and its two
// buttons from the top, so in a tall tile the buttons land on the cards, and "Start New
// Game" above the fields, where a pad's Down can't reach it. Hang all from the middle.
[HarmonyPatch(typeof(PlayHostMenuView), "Update")]
static class HostPagePatch
{
    const float HalfPage = (1080f - 68f) / 2f;      // of the page at 16:9, which it was made for

    static void Postfix(PlayHostMenuView __instance)
    {
        var p = __instance.BasicSettingsPanel;
        if (p == null) return;
        Centre(p.AdvancedSettingsButton, 0f);
        Centre(p.HostNewButton, -12f);          // bigger text makes the fields taller
    }

    static void Centre(SimpleStunButton b, float extra)
    {
        if (b == null) return;
        var r = b.transform.Cast<RectTransform>();
        if (r.anchorMin.y != 1f || r.anchorMax.y != 1f) return;
        var at = r.anchoredPosition;
        r.anchorMin = new Vector2(r.anchorMin.x, 0.5f);
        r.anchorMax = new Vector2(r.anchorMax.x, 0.5f);
        r.anchoredPosition = new Vector2(at.x, at.y + HalfPage + extra);
    }
}

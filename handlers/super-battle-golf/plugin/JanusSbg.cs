// JanusSbg: BepInEx 5 plugin of the Janus Super Battle Golf handler.
//
// The game's online play needs an Epic Online Services login with a real Steam
// ticket (one per Steam account), but it also has a direct KCP transport that it
// uses for "Play Offline". This plugin keeps every instance offline and joins
// them over that transport on 127.0.0.1: instance 1 hosts, the others connect.
// Everything is configured through JANUS_SBG_* environment variables (set by
// handler.js); without JANUS_SBG_ROLE the plugin does nothing.
using System;
using System.Collections.Generic;
using System.Reflection;
using BepInEx;
using BepInEx.Logging;
using Cysharp.Threading.Tasks;
using FMODUnity;
using HarmonyLib;
using kcp2k;
using Mirror;
using TMPro;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UI;

namespace Janus.Sbg
{
    [BepInPlugin("janus.sbg", "Janus Super Battle Golf", "1.0.0")]
    public class Plugin : BaseUnityPlugin
    {
        internal static ManualLogSource Log;
        internal static bool Host, AutoStart, SkipIntro, MuteMusic, SkipTutorial, KeepVsync;
        internal static int FpsCap;
        internal static string PlayerName;
        internal static ushort Port;
        internal static int Width, Height;

        static string Env(string n) { return Environment.GetEnvironmentVariable(n) ?? ""; }

        void Awake()
        {
            Log = Logger;
            string role = Env("JANUS_SBG_ROLE");
            if (role.Length == 0) return;
            Host = role == "host";
            AutoStart = Env("JANUS_SBG_AUTOSTART") != "0";
            SkipIntro = Env("JANUS_SBG_SKIPINTRO") != "0";
            MuteMusic = Env("JANUS_SBG_MUTE_MUSIC") == "1";
            SkipTutorial = Env("JANUS_SBG_SKIPTUTORIAL") == "1";
            PlayerName = Env("JANUS_SBG_NAME");
            KeepVsync = Env("JANUS_SBG_VSYNC") == "1";
            int.TryParse(Env("JANUS_SBG_FPS"), out FpsCap);
            if (!ushort.TryParse(Env("JANUS_SBG_PORT"), out Port) || Port == 0) Port = 27777;
            string[] size = Env("JANUS_SBG_SIZE").Split('x');
            if (size.Length == 2) { int.TryParse(size[0], out Width); int.TryParse(size[1], out Height); }

            // Each patch class on its own: a game update that renames one
            // method must not take the others with it.
            Harmony harmony = new Harmony("janus.sbg");
            foreach (Type t in typeof(Plugin).Assembly.GetTypes())
            {
                if (t.GetCustomAttributes(typeof(HarmonyPatch), false).Length == 0) continue;
                try { harmony.CreateClassProcessor(t).Patch(); }
                catch (Exception e) { Log.LogError("patch " + t.Name + " failed (game updated?): " + e); }
            }

            Application.runInBackground = true;
            // Our own hidden object: the game may destroy BepInEx's manager.
            GameObject go = new GameObject("JanusSbg");
            go.hideFlags = HideFlags.HideAndDontSave;
            DontDestroyOnLoad(go);
            go.AddComponent<Driver>();
            Log.LogInfo("role " + role + ", name '" + PlayerName + "', port " + Port
                        + ", size " + Width + "x" + Height + ", autostart " + AutoStart);
        }

        // Vsync off (it upset the second player's picture) with a frame cap, so
        // that doesn't mean as many frames as the GPU can draw, times the
        // number of players. Sets Unity's values only: the profile's saved
        // settings stay as they are. A lower limit chosen in the game wins.
        internal static void FrameRate()
        {
            if (KeepVsync) return;
            int cap = FpsCap > 0 ? FpsCap : int.MaxValue;
            if (GameSettings.IsInitialized)
            {
                int own = GameSettings.All.Graphics.FpsLimit;          // above 300 = "off"
                if (own > 0 && own <= 300) cap = Math.Min(cap, own);
            }
            int forced = (int)AccessTools.Field(typeof(GameSettings.GraphicsSettings), "fpsLimitOverride").GetValue(null);
            if (forced > 0) cap = Math.Min(cap, forced);
            int target = cap == int.MaxValue ? -1 : cap;
            if (QualitySettings.vSyncCount == 0 && Application.targetFrameRate == target) return;
            Log.LogInfo("vsync " + QualitySettings.vSyncCount + " -> 0, frame cap "
                        + Application.targetFrameRate + " -> " + target);
            QualitySettings.vSyncCount = 0;
            Application.targetFrameRate = target;
        }

        internal static object Get(object o, string field)
        {
            return AccessTools.Field(o.GetType(), field).GetValue(o);
        }

        internal static void UseDirectTransport()
        {
            BNetworkManager m = BNetworkManager.singleton;
            AccessTools.Method(typeof(BNetworkManager), "SetTransport").Invoke(m, new object[] { TransportType.Kcp });
            PortTransport p = m.transport as PortTransport;
            if (p != null) p.Port = Port;
        }
    }

    // Starts the session / joins it, and keeps small settings in place.
    class Driver : MonoBehaviour
    {
        float next, readySince = -1f, nextJoin;
        bool hosted, joinedOnce, tutorialDone, labelled;
        static bool connecting;
        MainMenu labelledMenu;

        string scene = "";
        float measureFrom;
        int frames;

        // One line per scene saying what the game really does: proof in the log
        // that the game's own settings or a scene change didn't undo the cap.
        void Measure()
        {
            string now = SceneManager.GetActiveScene().name;
            if (now != scene) { scene = now; measureFrom = Time.unscaledTime + 8f; frames = 0; return; }
            if (measureFrom < 0f || Time.unscaledTime < measureFrom) return;
            frames++;
            float t = Time.unscaledTime - measureFrom;
            if (t < 5f) return;
            measureFrom = -1f;
            Plugin.Log.LogInfo("scene " + scene + ": " + (frames / t).ToString("0.#") + " fps, vSyncCount "
                               + QualitySettings.vSyncCount + ", targetFrameRate " + Application.targetFrameRate);
        }

        void Update()
        {
            Measure();
            if (Time.unscaledTime < next) return;
            next = Time.unscaledTime + 0.25f;
            try { Tick(); }
            catch (Exception e) { Plugin.Log.LogError(e); next = Time.unscaledTime + 5f; }
        }

        void Tick()
        {
            if (!Application.runInBackground) Application.runInBackground = true;
            ApplySound();
            Plugin.FrameRate();
            Names.Tick();
            if (Plugin.SkipTutorial && !tutorialDone && SingletonBehaviour<TutorialManager>.HasInstance
                && GameSettings.IsInitialized)
            {
                AccessTools.Method(typeof(TutorialManager), "FinishInstantlyInternal")
                    .Invoke(SingletonBehaviour<TutorialManager>.Instance, null);
                tutorialDone = true;
                Plugin.Log.LogInfo("tutorial marked finished");
            }
            if (NetworkClient.isConnected) { joinedOnce = true; connecting = false; }
            else if (connecting && !NetworkClient.active)
            {
                connecting = false;
                nextJoin = Time.unscaledTime + 3f;
                Plugin.Log.LogInfo("could not reach player 1 yet");
                LoadingScreen.Hide();
            }

            if (!SingletonBehaviour<MainMenu>.HasInstance) { readySince = -1f; return; }
            MainMenu menu = SingletonBehaviour<MainMenu>.Instance;
            if (menu != labelledMenu) { labelledMenu = menu; labelled = false; }
            if (!Plugin.Host && !labelled) labelled = Label(menu);

            if (NetworkServer.active || NetworkClient.active || !MenuReady(menu))
            {
                readySince = -1f;
                return;
            }
            if (readySince < 0f) readySince = Time.unscaledTime;
            if (!Plugin.AutoStart || Time.unscaledTime - readySince < 1f || LoadingScreen.IsVisible) return;
            if (Plugin.Host)
            {
                if (!hosted) { hosted = true; Host(menu); }
            }
            else if (!joinedOnce && Time.unscaledTime >= nextJoin)
            {
                nextJoin = Time.unscaledTime + 3f;
                Join();
            }
        }

        static bool MenuReady(MainMenu menu)
        {
            if (BNetworkManager.singleton == null || !GameSettings.IsInitialized) return false;
            if (LoadingScreen.IsVisible || !(Plugin.SkipIntro || (bool)Plugin.Get(menu, "finishedIntro"))) return false;
            if (((UniTask)Plugin.Get(menu, "loadCoursesTask")).Status == UniTaskStatus.Pending) return false;
            LobbyBrowser browser = (LobbyBrowser)Plugin.Get(menu, "lobbyBrowser");
            return browser.IsInitialized;
        }

        static void Host(MainMenu menu)
        {
            LobbyInitializationMenu init = (LobbyInitializationMenu)Plugin.Get(menu, "lobbyInitializationMenu");
            if (Plugin.Get(init, "settings") == null) { Plugin.Log.LogWarning("lobby settings not loaded yet"); return; }
            Plugin.Log.LogInfo("hosting");
            FullScreenMessage.Hide();
            AccessTools.Method(typeof(LobbyInitializationMenu), "StartGameInternal")
                .Invoke(init, new object[] { true });
        }

        internal static void Join()
        {
            if (NetworkServer.active || NetworkClient.active || BNetworkManager.singleton == null) return;
            Plugin.Log.LogInfo("joining 127.0.0.1:" + Plugin.Port);
            FullScreenMessage.Hide();
            Plugin.UseDirectTransport();
            // Not the game's ConnectKcp: it insists on a valid Epic lobby even
            // for a direct connection ("Lobby closed").
            LoadingScreen.Show(false);
            BNetworkManager.singleton.networkAddress = "127.0.0.1";
            BNetworkManager.singleton.StartClient();
            connecting = true;
        }

        // The other players' main button joins player 1 instead of hosting.
        static bool Label(MainMenu menu)
        {
            Button b = (Button)Plugin.Get(menu, "startGameButton");
            TMP_Text text = b == null ? null : b.GetComponentInChildren<TMP_Text>(true);
            if (text == null) return false;
            foreach (MonoBehaviour m in b.GetComponentsInChildren<MonoBehaviour>(true))
                if (m != null && m.GetType().Name.StartsWith("Localize")) m.enabled = false;
            text.text = "JOIN PLAYER 1";
            return true;
        }

        static void ApplySound()
        {
            if (!GameSettings.IsInitialized) return;
            // Bus volume only: the profile's saved settings keep their values.
            if (Plugin.MuteMusic) RuntimeManager.GetBus("bus:/Music").setVolume(0f);
        }
    }

    // Offline play has no player names (everyone is "Player <id>"): each
    // instance tells the host its profile name, the host tells everyone.
    public struct NameMessage : NetworkMessage
    {
        public ulong guid;
        public string name;
    }

    static class Names
    {
        static readonly Dictionary<ulong, string> names = new Dictionary<ulong, string>();
        static bool serializers, serverRegistered, clientRegistered;
        static ulong sentFor;
        static float nextSend;

        static void Serializers()
        {
            if (serializers) return;
            serializers = true;
            Writer<NameMessage>.write = delegate(NetworkWriter w, NameMessage m) { w.WriteULong(m.guid); w.WriteString(m.name); };
            Reader<NameMessage>.read = delegate(NetworkReader r)
            {
                NameMessage m = new NameMessage();
                m.guid = r.ReadULong();
                m.name = r.ReadString();
                return m;
            };
        }

        public static void Tick()
        {
            if (!NetworkServer.active) serverRegistered = false;
            if (!NetworkClient.active) { clientRegistered = false; sentFor = 0; }
            if (!NetworkServer.active && !NetworkClient.active) { names.Clear(); return; }
            Serializers();
            if (NetworkServer.active && !serverRegistered)
            {
                NetworkServer.RegisterHandler<NameMessage>(OnServer);
                serverRegistered = true;
            }
            if (NetworkClient.active && !clientRegistered)
            {
                NetworkClient.RegisterHandler<NameMessage>(OnClient);
                clientRegistered = true;
            }
            ulong guid = BNetworkManager.LocalPlayerGuidOnServer;
            if (guid == 0 || !NetworkClient.isConnected || !NetworkClient.ready || Plugin.PlayerName.Length == 0) return;
            // Resent now and then: late joiners and name caches cleared by the game.
            if (guid == sentFor && Time.unscaledTime < nextSend) return;
            sentFor = guid;
            nextSend = Time.unscaledTime + 3f;
            if (NetworkServer.active) Publish(guid, Plugin.PlayerName);
            else NetworkClient.Send(new NameMessage { guid = guid, name = Plugin.PlayerName });
        }

        static void OnServer(NetworkConnectionToClient c, NameMessage m)
        {
            // The id the game itself gives a direct connection.
            ulong guid = (ulong)(c.connectionId + 1);
            Publish(guid, m.name);
            foreach (KeyValuePair<ulong, string> p in new List<KeyValuePair<ulong, string>>(names))
                c.Send(new NameMessage { guid = p.Key, name = p.Value });
        }

        static void Publish(ulong guid, string name)
        {
            Store(guid, name);
            foreach (NetworkConnectionToClient c in NetworkServer.connections.Values)
                if (c != NetworkServer.localConnection && c.isAuthenticated)
                    c.Send(new NameMessage { guid = guid, name = name });
        }

        static void OnClient(NameMessage m) { Store(m.guid, m.name); }

        static void Store(ulong guid, string name)
        {
            names[guid] = name;
            var cache = (Dictionary<ulong, PlayerNameManager.Name>)
                AccessTools.Field(typeof(PlayerNameManager), "playerNamesPerGuid").GetValue(null);
            PlayerNameManager.Name old;
            if (cache.TryGetValue(guid, out old) && old.rawName == name) return;
            cache[guid] = new PlayerNameManager.Name(name);
            Delegate changed = AccessTools.Field(typeof(PlayerNameManager), "CachedPlayerNameChanged").GetValue(null) as Delegate;
            if (changed != null) changed.DynamicInvoke(guid);
            Plugin.Log.LogInfo("player " + guid + " is " + name);
        }
    }

    // No Epic login: it needs a real Steam ticket, and a failed one only brings
    // up a "failed to connect" box.
    [HarmonyPatch(typeof(BEosAuthManager), "LogIn")]
    static class NoEosLogin
    {
        static bool Prefix() { return false; }
    }

    // The game plays its intro only on the first visit of the main menu; say
    // this one is a later visit.
    [HarmonyPatch(typeof(MainMenu), "Start")]
    static class NoIntro
    {
        static void Prefix()
        {
            if (Plugin.SkipIntro) AccessTools.Field(typeof(MainMenu), "showedMenuOnStartup").SetValue(null, true);
        }
    }

    // Voice chat travels over Epic's P2P, so it can't work offline: leave the
    // microphone alone. Listing recording devices has also crashed the game
    // (FMOD getRecordNumDrivers, segfault) under Janus's audio setup.
    [HarmonyPatch(typeof(GameSettings.AudioSettings), "RefreshInputDevices")]
    static class NoMicList
    {
        static bool Prefix() { return false; }
    }

    [HarmonyPatch(typeof(ProximityChat.VoiceRecorder), "SetupRecordingWithDriver")]
    static class NoMicSetup
    {
        static bool Prefix(ProximityChat.VoiceRecorder __instance)
        {
            AccessTools.Field(typeof(ProximityChat.VoiceRecorder), "_recordedSamplesQueue")
                .SetValue(__instance, new ProximityChat.VoiceDataQueue<short>(96000u));
            return false;
        }
    }

    [HarmonyPatch(typeof(ProximityChat.VoiceRecorder), "StartRecording")]
    static class NoRecording
    {
        static bool Prefix() { return false; }
    }

    [HarmonyPatch(typeof(MainMenu), "ShowMessageOfTheDayIfNeeded")]
    static class NoMessageOfTheDay
    {
        static bool Prefix() { return false; }
    }

    // Y on the main menu opens a web browser on top of the game.
    [HarmonyPatch(typeof(MainMenu), "OpenDiscord")]
    static class NoDiscord
    {
        static bool Prefix() { return false; }
    }

    // Player 1's "start game": host directly, without the offline question.
    [HarmonyPatch(typeof(LobbyInitializationMenu), "StartGameInternal")]
    static class HostDirect
    {
        static void Prefix(ref bool allowOffline)
        {
            allowOffline = true;
            Plugin.UseDirectTransport();
        }
    }

    [HarmonyPatch(typeof(MainMenu), "StartGame")]
    static class JoinInstead
    {
        static bool Prefix()
        {
            if (Plugin.Host) return true;
            Driver.Join();
            return false;
        }
    }

    [HarmonyPatch(typeof(MainMenu), "OpenLobbyBrowser")]
    static class BrowserJoins
    {
        static bool Prefix()
        {
            if (!Plugin.Host) Driver.Join();
            return false;
        }
    }

    // A direct-connect host refuses everyone ("not accepting connections": it is
    // offline) and checks Epic lobby membership: accept the local players.
    [HarmonyPatch(typeof(BClientAuthenticator), "OnServerAuthenticationRequestMessage")]
    static class AcceptLocal
    {
        static bool Prefix(BClientAuthenticator __instance, NetworkConnectionToClient __0)
        {
            string address = __0.address ?? "";
            if (!(Transport.active is KcpTransport)) return true;
            if (!(address.EndsWith("127.0.0.1") || address == "::1" || address == "localhost"))
            {
                Plugin.Log.LogWarning("not accepting " + address + " (not this machine)");
                return true;
            }
            Plugin.Log.LogInfo("accepting connection " + __0.connectionId);
            AccessTools.Method(typeof(BClientAuthenticator), "ServerAcceptRequest")
                .Invoke(__instance, new object[] { __0, false });
            return false;
        }
    }

    // Offline players have no Epic id: the game's name/icon update throws on
    // that and stops half way.
    [HarmonyPatch(typeof(BEosLobbyManager), "TryGetExternalAccountInfoFor")]
    static class NoEpicAccount
    {
        static bool Prefix(Epic.OnlineServices.ProductUserId __0, ref bool __result)
        {
            if (__0 != null) return true;
            __result = false;
            return false;
        }
    }

    // Without an Epic lobby nobody is the "party leader"; the host is (the game
    // syncs golf carts by it).
    [HarmonyPatch(typeof(PlayerId), "IsPartyLeader", MethodType.Getter)]
    static class HostLeads
    {
        static void Postfix(PlayerId __instance, ref bool __result)
        {
            if (Transport.active is KcpTransport) __result = __instance.Guid == 1;
        }
    }

    // The saved display mode (fullscreen at the monitor's size) would make the
    // window bigger than its tile.
    [HarmonyPatch(typeof(GameSettings.GraphicsSettings), "Apply")]
    static class TileResolution
    {
        static void Prefix(GameSettings.GraphicsSettings __instance)
        {
            if (Plugin.Width <= 0 || Plugin.Height <= 0) return;
            Type t = typeof(GameSettings.GraphicsSettings);
            AccessTools.Field(t, "screenWidth").SetValue(__instance, Plugin.Width);
            AccessTools.Field(t, "screenHeight").SetValue(__instance, Plugin.Height);
            AccessTools.Field(t, "fullscreen").SetValue(__instance, false);
        }
    }

    // The game sets vsync and its frame limit whenever it applies its
    // settings; put ours back at once (the Driver also checks, for anything
    // else that sets them, e.g. a change of quality level).
    [HarmonyPatch(typeof(GameSettings.GraphicsSettings), "Apply")]
    static class OwnFrameRate
    {
        static void Postfix() { Plugin.FrameRate(); }
    }
}

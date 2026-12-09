// BepInEx 5 plugin for Janus (Mycopunk): allow modded joiners.
// Mycopunk refuses joiners that load any BepInEx plugin ("Host does not
// allow modded clients to join") unless the host's "Allow modded joiners"
// lobby option is on, and PlayerOptions.InitializeConfig() resets that
// option to off on every start. In a Janus session every instance loads
// BepInEx (UI scale), so this turns the option on right after the game's
// config is initialised. The host can still switch it off in the lobby.
using BepInEx;
using HarmonyLib;

[BepInPlugin("janus.myco.modjoin", "Janus allow modded joiners", "1.0.0")]
public class JanusMycoModJoin : BaseUnityPlugin
{
    void Awake()
    {
        new Harmony("janus.myco.modjoin").PatchAll(typeof(JanusMycoModJoin));
        Allow();   // in case the config was initialised before we loaded
    }

    [HarmonyPatch(typeof(PlayerOptions), nameof(PlayerOptions.InitializeConfig))]
    [HarmonyPostfix]
    static void Allow()
    {
        try
        {
            PlayerOptions.SetConfig<float>("AllowModJoin", 1f);
            UnityEngine.Debug.Log("[Janus] AllowModJoin = 1 (modded joiners allowed)");
        }
        catch (System.Exception e)
        {
            UnityEngine.Debug.Log("[Janus] AllowModJoin not set yet: " + e.Message);
        }
    }
}

// Auto-join (JANUS_MYCO_AUTOJOIN=1, every instance but the host's): as soon
// as the game's join window exists (the player is past the title screen),
// find the host's ship lobby in Steam's lobby list (owner =
// JANUS_HOST_STEAMID, the session's player 1) and join it through the
// game's own JoinFriendsWindow.JoinLobby, as "Join a Crew" would. A few
// tries, then it stays out of the way.
[BepInPlugin("janus.myco.autojoin", "Janus join the host", "1.0.0")]
public class JanusMycoAutoJoin : BaseUnityPlugin
{
    ulong _host;
    float _next;
    int _tries;
    bool _done;
    System.Threading.Tasks.Task<Steamworks.Data.Lobby[]> _query;

    void Awake()
    {
        ulong h;
        if (System.Environment.GetEnvironmentVariable("JANUS_MYCO_AUTOJOIN") == "1"
            && ulong.TryParse(System.Environment.GetEnvironmentVariable("JANUS_HOST_STEAMID"), out h))
            _host = h;
        else
            _done = true;
        Logger.LogInfo(_done ? "auto-join off" : "auto-join to the ship of " + _host);
    }

    void Update()
    {
        if (_done) return;
        if (_query != null)
        {
            if (!_query.IsCompleted) return;
            var lobbies = _query.Status == System.Threading.Tasks.TaskStatus.RanToCompletion ? _query.Result : null;
            _query = null;
            Join(lobbies);
            return;
        }
        if (UnityEngine.Time.unscaledTime < _next) return;
        _next = UnityEngine.Time.unscaledTime + 5f;
        if (UnityEngine.Resources.FindObjectsOfTypeAll<JoinFriendsWindow>().Length == 0) return;
        try
        {
            if (Steamworks.SteamClient.SteamId.Value == _host) { _done = true; return; }
            _query = Steamworks.SteamMatchmaking.LobbyList.WithMaxResults(50).RequestAsync();
        }
        catch (System.Exception e) { Logger.LogWarning("lobby list: " + e.Message); }
    }

    void Join(Steamworks.Data.Lobby[] lobbies)
    {
        if (lobbies != null)
            foreach (var l in lobbies)
            {
                if (l.Owner.Id.Value != _host) continue;
                Logger.LogInfo("joining the host's ship, lobby " + l.Id.Value);
                try { JoinFriendsWindow.JoinLobby(l.Id.Value); _done = true; }
                catch (System.Exception e) { Logger.LogWarning("join: " + e.Message); }
                return;
            }
        if (++_tries >= 120) { _done = true; Logger.LogInfo("host's ship not found; join from the CREW tab"); }
    }
}

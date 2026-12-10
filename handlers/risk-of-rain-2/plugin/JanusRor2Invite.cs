// JanusRor2Invite: the host's lobby invites the other split-screen players
// by itself. RoR2's lobby invite ("+" in the lobby panel) is mouse-only;
// its console command lobby_open_invite_overlay does the same, and under
// Goldberg (auto_send_invite.txt) that sends a real invite to every other
// instance, which joins by itself (auto_accept_invite.txt).
// Active only with JANUS_ROR2_HOST=1 (Janus sets it for player 1): once per
// lobby the player owns, again when a new lobby is made. Reflection only,
// so a game update that renames something just logs and does nothing.
using System;
using System.Reflection;
using BepInEx;
using UnityEngine;

[BepInPlugin("janus.ror2.invite", "Janus RoR2 Invite", "1.0.0")]
public class JanusRor2Invite : BaseUnityPlugin
{
    float next;
    string invitedFor = "";
    object lobbyManager;
    bool broken;

    void Awake()
    {
        if (Environment.GetEnvironmentVariable("JANUS_ROR2_HOST") != "1") { enabled = false; return; }
        Logger.LogInfo("host: will invite the others when the lobby exists");
    }

    static object Get(object o, string name)
    {
        if (o == null) return null;
        var t = o as Type ?? o.GetType();
        var inst = o is Type ? null : o;
        const BindingFlags F = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static | BindingFlags.Instance;
        var p = t.GetProperty(name, F);
        if (p != null) return p.GetValue(inst, null);
        var f = t.GetField(name, F);
        return f != null ? f.GetValue(inst) : null;
    }

    void Update()
    {
        if (broken || Time.unscaledTime < next) return;
        next = Time.unscaledTime + 2f;
        try
        {
            var asm = typeof(RoR2.RoR2Application).Assembly;
            if (lobbyManager == null)
                lobbyManager = Get(asm.GetType("RoR2.PlatformSystems"), "lobbyManager");
            if (lobbyManager == null) return;
            if (!(Get(lobbyManager, "isInLobby") is bool inLobby) || !inLobby) return;
            if (!(Get(lobbyManager, "ownsLobby") is bool owns) || !owns) return;
            var id = Convert.ToString(Get(lobbyManager, "CurrentLobbyId") ?? Get(lobbyManager, "currentLobby") ?? "lobby");
            if (id == invitedFor) return;
            var console = Get(asm.GetType("RoR2.Console"), "instance");
            if (console == null) return;
            foreach (var m in console.GetType().GetMethods(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance))
            {
                if (m.Name != "SubmitCmd") continue;
                var ps = m.GetParameters();
                if (ps.Length < 2 || ps[1].ParameterType != typeof(string)) continue;
                var args = new object[ps.Length];
                args[0] = null; args[1] = "lobby_open_invite_overlay";
                for (int i = 2; i < ps.Length; i++) args[i] = ps[i].HasDefaultValue ? ps[i].DefaultValue : null;
                m.Invoke(console, args);
                invitedFor = id;
                Logger.LogInfo("lobby " + id + ": invited the others");
                return;
            }
            Logger.LogWarning("RoR2.Console.SubmitCmd not found"); broken = true;
        }
        catch (Exception e) { Logger.LogWarning("invite failed: " + e); broken = true; }
    }
}

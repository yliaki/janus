// JanusSsmpJoin: a BepInEx 5 plugin for Silksong + SSMP under Janus.
//
// SSMP's "Start Multiplayer" screen is mouse-driven (tabs, Host/Connect
// buttons). With this plugin a player only has to open that screen (the
// title menu works with a pad): it switches to the Direct IP tab and
//   - in player 1's game (JANUS_INSTANCE_RANK 0) presses HOST,
//   - in the others presses CONNECT (127.0.0.1 and the port are prefilled by
//     the handler) once the host is up: SSMP's UDP port can't be bound then.
// SSMP then shows the save slots, as after a click. Everything SSMP-side is
// reached by reflection (no compile-time dependency on SSMP.dll).
// JANUS_SSMP_AUTO=0 turns it off.
using System;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using BepInEx;
using System.Collections.Generic;
using UnityEngine;

[BepInPlugin("janus.ssmp.join", "Janus SSMP join", "1.1.0")]
public class JanusSsmpJoin : BaseUnityPlugin
{
    // No Harmony on SSMP's types: patching ConnectInterface at load time ran
    // its static initialisers before the window had a size (every layout
    // value NaN: an invisible panel). The instance is found by walking
    // SSMP's object graph instead, once SSMP is up.
    const BindingFlags All = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static;
    object _iface;                 // SSMP.Ui.ConnectInterface
    bool _host, _acted, _wasOpen;
    int _port = 26960;
    float _next, _openedAt;
    int _tries, _retries;
    float _actedAt;

    void Awake()
    {
        if (Environment.GetEnvironmentVariable("JANUS_SSMP_AUTO") == "0") { Logger.LogInfo("off"); enabled = false; return; }
        int rank;
        _host = !int.TryParse(Environment.GetEnvironmentVariable("JANUS_INSTANCE_RANK"), out rank) || rank == 0;
        int p;
        if (int.TryParse(Environment.GetEnvironmentVariable("JANUS_SSMP_PORT"), out p)) _port = p;
        Logger.LogInfo(_host ? "host: HOST when the multiplayer screen opens"
                             : "client: CONNECT when the multiplayer screen opens and the host is up");
    }

    // Breadth-first through the fields of SSMP's objects (from its plugin
    // component) for the ConnectInterface.
    object FindInterface()
    {
        foreach (var mb in Resources.FindObjectsOfTypeAll<MonoBehaviour>())
        {
            if (mb == null || mb.GetType().FullName != "SSMP.SSMPPlugin") continue;
            var asm = mb.GetType().Assembly;
            var seen = new System.Collections.Generic.HashSet<object>();
            var queue = new System.Collections.Generic.Queue<KeyValuePair<object, int>>();
            queue.Enqueue(new KeyValuePair<object, int>(mb, 0));
            while (queue.Count > 0)
            {
                var kv = queue.Dequeue();
                var o = kv.Key;
                if (o == null || !seen.Add(o)) continue;
                if (o.GetType().FullName == "SSMP.Ui.ConnectInterface") return o;
                if (kv.Value >= 5) continue;
                for (var t = o.GetType(); t != null && t.Assembly == asm; t = t.BaseType)
                    foreach (var f in t.GetFields(BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.DeclaredOnly))
                    {
                        if (f.FieldType.IsPrimitive || f.FieldType == typeof(string)) continue;
                        object v;
                        try { v = f.GetValue(o); } catch { continue; }
                        if (v != null && v.GetType().Assembly == asm) queue.Enqueue(new KeyValuePair<object, int>(v, kv.Value + 1));
                    }
            }
        }
        return null;
    }

    bool MenuOpen()
    {
        var g = _iface.GetType().GetField("_backgroundGroup", All)?.GetValue(_iface);
        var m = g?.GetType().GetMethod("IsHierarchyActive", All);
        return m != null && (bool)m.Invoke(g, null);
    }

    void Fill(Type t, string field, string value)
    {
        var input = t.GetField(field, All)?.GetValue(_iface);
        if (input == null) return;
        var it = input.GetType();
        var get = it.GetMethod("GetInput", All) ?? FindIface(it, "GetInput");
        var set = it.GetMethod("SetInput", All) ?? FindIface(it, "SetInput");
        if (get == null || set == null) return;
        if (string.IsNullOrEmpty((string)get.Invoke(input, null))) set.Invoke(input, new object[] { value });
    }

    static MethodInfo FindIface(Type t, string name)
    {
        foreach (var i in t.GetInterfaces()) { var m = i.GetMethod(name); if (m != null) return m; }
        return null;
    }

    // Is anything bound to the port? Linux: /proc/net/udp (a test bind would
    // succeed anyway: Mono sets SO_REUSEADDR on both sockets).
    bool HostUp()
    {
        string hex = ":" + _port.ToString("X4") + " ";
        foreach (var f in new[] { "/proc/net/udp", "/proc/net/udp6" })
        {
            try
            {
                if (!System.IO.File.Exists(f)) continue;
                foreach (var line in System.IO.File.ReadAllLines(f))
                {
                    var cols = line.Trim().Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
                    if (cols.Length > 1 && (cols[1] + " ").EndsWith(hex)) return true;
                }
            }
            catch (Exception) { }
        }
        if (System.IO.File.Exists("/proc/net/udp")) return false;
        try
        {
            using (var u = new UdpClient(AddressFamily.InterNetwork))
                u.Client.Bind(new IPEndPoint(IPAddress.Any, _port));
            return false;
        }
        catch (SocketException) { return true; }
    }

    void Update()
    {
        if (Time.unscaledTime < _next) return;
        _next = Time.unscaledTime + 1f;
        try
        {
            if (_iface == null)
            {
                _iface = FindInterface();
                if (_iface == null) { if (++_tries % 15 == 1) Logger.LogInfo("SSMP's connect screen not found yet"); return; }
                Logger.LogInfo("found SSMP's connect screen");
                _tries = 0;
            }
            bool open = MenuOpen();
            if (open && !_wasOpen) { _openedAt = Time.unscaledTime; _acted = false; _tries = 0; }
            _wasOpen = open;
            // Still on this screen well after a CONNECT: it failed (the host
            // not in its game yet, ...): try again.
            if (open && _acted && !_host && Time.unscaledTime - _actedAt > 10f && _retries < 30)
            {
                _acted = false; _retries++;
            }
            if (!open || _acted || Time.unscaledTime - _openedAt < 1.5f) return;
            var t = _iface.GetType();
            var tabType = t.GetNestedType("Tab", All);
            t.GetMethod("SwitchTab", All)?.Invoke(_iface, new[] { Enum.Parse(tabType, "DirectIp") });
            // Empty fields (only a placeholder shown) fail SSMP's checks.
            Fill(t, "_portInput", _port.ToString());
            Fill(t, "_addressInput", "127.0.0.1");
            if (_host)
            {
                t.GetMethod("OnStartButtonPressed", All).Invoke(_iface, null);
                _acted = true;
                Logger.LogInfo("pressed HOST (Direct IP)");
            }
            else if (HostUp())
            {
                t.GetMethod("OnDirectConnectButtonPressed", All).Invoke(_iface, null);
                _acted = true; _actedAt = Time.unscaledTime;
                Logger.LogInfo("pressed CONNECT (Direct IP)");
            }
            else if (++_tries % 10 == 1) Logger.LogInfo("waiting for the host (port " + _port + ")");
        }
        catch (Exception e) { Logger.LogWarning("auto host/connect: " + e); _acted = true; }
    }
}

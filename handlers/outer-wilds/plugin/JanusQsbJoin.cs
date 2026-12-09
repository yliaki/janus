// JanusQsbJoin: an OWML mod for Quantum Space Buddies under Janus.
//
// QSB's "Connect to Multiplayer" popup wants an address typed (its OK stays
// off while the field is empty), which a controller player can't do without
// an on-screen keyboard. This mod, in every game but the host's
// (JANUS_INSTANCE_RANK > 0):
//   - fills the popup's field with the host's address (127.0.0.1), so OK is
//     one press, and
//   - connects by itself from the title screen as soon as the host's game is
//     open to multiplayer: QSB's server binds its KCP port (UDP), so a port
//     we can't bind means the host is up. One try per title screen, again
//     after 20 s if it didn't connect.
// In every game (JANUS_OW_SKIP_PROLOGUE=1, the handler's "skipPrologue"
// option): the player knows the launch codes as soon as the solar system
// loads (PlayerData.LearnLaunchCodes, saved), so the ship can be flown
// without the observatory prologue.
// Everything QSB-side is reached by reflection (QSB.Menus.MenuManager,
// QSB.QSBCore): no compile-time dependency on QSB's assembly.
using System;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using OWML.ModHelper;
using UnityEngine;
using UnityEngine.UI;

namespace JanusQsbJoin
{
    public class JanusQsbJoin : ModBehaviour
    {
        const BindingFlags All = BindingFlags.Public | BindingFlags.NonPublic |
                                 BindingFlags.Instance | BindingFlags.Static;
        string _address = "127.0.0.1";
        int _port = 7777;
        bool _client;
        bool _autoJoin = true;
        bool _skipPrologue, _codesDone;
        Type _menuType, _coreType;
        float _nextTry;
        int _tries;
        OWScene _scene = OWScene.None;
        float _sceneSince;
        object _lastPopupField;

        void Start()
        {
            int rank;
            _client = int.TryParse(Environment.GetEnvironmentVariable("JANUS_INSTANCE_RANK"), out rank) && rank > 0;
            var a = Environment.GetEnvironmentVariable("JANUS_QSB_ADDRESS");
            if (!string.IsNullOrEmpty(a)) _address = a;
            int p;
            if (int.TryParse(Environment.GetEnvironmentVariable("JANUS_QSB_PORT"), out p)) _port = p;
            _autoJoin = Environment.GetEnvironmentVariable("JANUS_QSB_AUTOJOIN") != "0";
            _skipPrologue = Environment.GetEnvironmentVariable("JANUS_OW_SKIP_PROLOGUE") == "1";
            ModHelper.Console.WriteLine($"Janus: {(_client ? "client" : "host")}, {_address}:{_port}, auto join {_autoJoin}");
        }

        Type Find(string name)
        {
            foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
            {
                var t = asm.GetType(name, false);
                if (t != null) return t;
            }
            return null;
        }

        static object Get(Type t, object o, string name)
        {
            var f = t.GetField(name, All);
            if (f != null) return f.GetValue(o);
            var p = t.GetProperty(name, All);
            return p != null ? p.GetValue(o, null) : null;
        }

        // QSB's server holds the KCP port: if we can't bind it, the host is up.
        bool HostListening()
        {
            try
            {
                using (var u = new UdpClient(AddressFamily.InterNetwork))
                {
                    u.Client.Bind(new IPEndPoint(IPAddress.Any, _port));
                }
                return false;
            }
            catch (SocketException)
            {
                return true;
            }
        }

        void Update()
        {
            var scene = LoadManager.GetCurrentScene();
            if (_skipPrologue && !_codesDone && scene == OWScene.SolarSystem)
            {
                _codesDone = true;
                try
                {
                    if (!PlayerData.KnowsLaunchCodes())
                    {
                        PlayerData.LearnLaunchCodes();
                        PlayerData.SaveCurrentGame();
                        ModHelper.Console.WriteLine("Janus: launch codes learnt (prologue skipped)");
                    }
                }
                catch (Exception e) { ModHelper.Console.WriteLine("Janus: launch codes: " + e.Message); }
            }
            if (!_client) return;
            if (scene != _scene)
            {
                _scene = scene;
                _sceneSince = Time.unscaledTime;
                _tries = 0;
                _nextTry = 0;
            }
            if (_menuType == null) _menuType = Find("QSB.Menus.MenuManager");
            if (_coreType == null) _coreType = Find("QSB.QSBCore");
            if (_menuType == null || _coreType == null) return;
            var menu = Get(_menuType, null, "Instance");
            if (menu == null) return;
            FillPopup(menu);
            if (!_autoJoin || scene != OWScene.TitleScreen) return;
            if (Time.unscaledTime - _sceneSince < 4f || Time.unscaledTime < _nextTry || _tries >= 6) return;
            _nextTry = Time.unscaledTime + 1f;
            if (Get(_coreType, null, "IsInMultiplayer") is bool inMp && inMp) return;
            var button = Get(_menuType, menu, "ConnectButton") as Component;
            if (button == null || !button.gameObject.activeInHierarchy) return;
            if (!HostListening()) return;
            _tries++;
            _nextTry = Time.unscaledTime + 20f;
            ModHelper.Console.WriteLine($"Janus: the host is up, connecting to {_address}");
            var popup = Get(_menuType, menu, "ConnectPopup");
            SetField(popup);
            _menuType.GetMethod("Connect", All).Invoke(menu, null);
        }

        InputField Field(object popup)
        {
            if (popup == null) return null;
            var m = popup.GetType().GetMethod("GetInputField", All);
            return m != null ? m.Invoke(popup, null) as InputField : null;
        }

        void SetField(object popup)
        {
            var f = Field(popup);
            if (f != null && string.IsNullOrEmpty(f.text)) f.text = _address;
        }

        // The popup clears its field each time it opens: fill it while it shows.
        void FillPopup(object menu)
        {
            var f = Field(Get(_menuType, menu, "ConnectPopup"));
            if (f == null || !f.gameObject.activeInHierarchy)
            {
                _lastPopupField = null;
                return;
            }
            if (_lastPopupField == (object)f) return;
            if (string.IsNullOrEmpty(f.text))
            {
                f.text = _address;
                _lastPopupField = f;
            }
        }
    }
}

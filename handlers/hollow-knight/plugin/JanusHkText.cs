// JanusHkText: a Hollow Knight Modding API mod of Janus's own that makes the
// game's running text bigger in small split-screen tiles.
//
// Hollow Knight draws its whole HUD/menu layer through a 16:9 HUD camera, so
// in a 1920x540 or 960x540 tile everything is half its 1080p size: item and
// charm descriptions, NPC dialogue and lore tablets end up ~10 px tall, too
// small to read on a TV from the sofa. Those texts are word-wrapped
// TextMeshPro (TMProOld) blocks with room to grow (dialogue boxes page their
// text; description panes have empty space below), so their font size is
// multiplied by JANUS_TEXT_SCALE (set by the handler, e.g. 1.5). Other texts
// (menus, titles, labels, the intro poem) are laid out at fixed places and
// are left alone (see Wanted()). JANUS_TEXT_DEBUG=1 logs every text shown.
//
// Built by build.sh against the Modding API's Assembly-CSharp; loaded from
// hollow_knight_Data/Managed/Mods/JanusHkText/.
using System;
using System.Collections.Generic;
using System.Globalization;
using UnityEngine;
using TMProOld;

namespace JanusHk
{
    public class JanusHkText : Modding.Mod
    {
        public JanusHkText() : base("JanusHkText") { }

        public override string GetVersion() { return "1.0"; }

        public override void Initialize()
        {
            float f;
            string s = Environment.GetEnvironmentVariable("JANUS_TEXT_SCALE");
            if (Environment.GetEnvironmentVariable("JANUS_TEXT_DEBUG") == "1") s = "1.0001";
            if (s == null || !float.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out f)
                || f < 1f || f > 3f)
            {
                Debug.Log("[JanusHkText] off (JANUS_TEXT_SCALE=" + (s ?? "unset") + ")");
                return;
            }
            var go = new GameObject("JanusHkText");
            UnityEngine.Object.DontDestroyOnLoad(go);
            go.AddComponent<JanusHkTextRunner>().factor = f;
            Debug.Log("[JanusHkText] wrapped text x" + f.ToString(CultureInfo.InvariantCulture));
        }
    }

    public class JanusHkTextRunner : MonoBehaviour
    {
        public float factor = 1f;
        public bool debug = Environment.GetEnvironmentVariable("JANUS_TEXT_DEBUG") == "1";
        readonly HashSet<int> dumped = new HashSet<int>();

        // Running text only: descriptions (inventory "Text Desc", charms,
        // journal, shops, ...) and everything the DialogueManager shows (NPC
        // dialogue, lore tablets, yes/no prompts). Fixed layouts (the intro
        // poem, titles, labels) would overlap if they grew.
        static bool Wanted(Transform t)
        {
            if (t.name.IndexOf("desc", StringComparison.OrdinalIgnoreCase) >= 0) return true;
            for (var p = t.parent; p != null; p = p.parent)
                if (p.name == "DialogueManager") return true;
            return false;
        }

        static string PathOf(Transform t)
        {
            string p = t.name;
            for (t = t.parent; t != null; t = t.parent) p = t.name + "/" + p;
            return p;
        }
        float next;
        // instance id -> the size we set (fontSize, or fontSizeMax when the
        // text auto-sizes). A text whose size differs from it was reset by the
        // game (or is new) and gets scaled again from its new size.
        readonly Dictionary<int, float> mine = new Dictionary<int, float>();

        void Update()
        {
            if (Time.unscaledTime < next) return;
            next = Time.unscaledTime + 0.25f;
            // Inactive ones too: a dialogue box is laid out into pages as it
            // opens, so it must already have its size by then.
            TextMeshPro[] all;
            try { all = Resources.FindObjectsOfTypeAll<TextMeshPro>(); }
            catch (Exception) { return; }
            foreach (var t in all)
            {
                if (t == null || !t.gameObject.scene.IsValid()) continue;
                if (debug && t.gameObject.activeInHierarchy && !string.IsNullOrEmpty(t.text) && dumped.Add(t.GetInstanceID()))
                    Debug.Log("[JanusHkText] " + PathOf(t.transform) + " wrap=" + t.enableWordWrapping +
                              " ov=" + t.OverflowMode + " size=" + t.fontSize + " auto=" + t.enableAutoSizing +
                              " text=" + t.text.Replace("\n", " ").Substring(0, Math.Min(40, t.text.Length)));
                if (!t.enableWordWrapping || !Wanted(t.transform)) continue;
                int id = t.GetInstanceID();
                float cur = t.enableAutoSizing ? t.fontSizeMax : t.fontSize;
                float set;
                if (mine.TryGetValue(id, out set) && Mathf.Abs(cur - set) < 0.01f) continue;
                float big = cur * factor;
                if (t.enableAutoSizing) t.fontSizeMax = big;
                else t.fontSize = big;
                mine[id] = big;
            }
        }
    }
}

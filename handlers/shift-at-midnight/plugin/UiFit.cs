// Bigger menus and HUD in small tiles. Every screen-space CanvasScaler
// (ScaleWithScreenSize) gets its reference resolution divided by a factor, at
// most $JANUS_UI_SCALE and only as far as nothing visible is pushed further
// off screen than at the game's own size. (Janus's native il2cpp_uiscale
// doesn't work here: the calls it uses are stripped from this Unity 6 build.)
using System;
using System.Collections.Generic;
using System.Globalization;
using UnityEngine;
using UnityEngine.UI;

internal class UiFit
{
    class State { public Vector2 original; public float factor = 1f; public int signature; }

    readonly float want;
    readonly Dictionary<int, State> states = new Dictionary<int, State>();
    float next, lookUntil, nextScalers;
    GameObject selected;
    readonly HashSet<int> seen = new HashSet<int>();

    public UiFit()
    {
        if (!float.TryParse(Environment.GetEnvironmentVariable("JANUS_UI_SCALE"), NumberStyles.Float,
                            CultureInfo.InvariantCulture, out want)) want = 1f;
    }

    // Searching the scene costs a frame hitch (10-25 ms in the night): only
    // just after a scene loads (*fresh*), when the menu selection moves (a
    // submenu opened) and, for new canvases, every 5 s.
    public void Tick(bool fresh)
    {
        if (want <= 1.01f || Time.unscaledTime < next) return;
        next = Time.unscaledTime + 0.5f;
        var events = UnityEngine.EventSystems.EventSystem.current;
        var now = events == null ? null : events.currentSelectedGameObject;
        if (now != selected)
        {
            selected = now;
            lookUntil = Time.unscaledTime + 1.5f;
        }
        bool look = fresh || Time.unscaledTime < lookUntil;
        if (!look && Time.unscaledTime < nextScalers) return;
        nextScalers = Time.unscaledTime + 5f;
        var scalers = UnityEngine.Object.FindObjectsOfType<CanvasScaler>();
        if (scalers.Length == 0) return;
        foreach (var scaler in scalers)
            if (seen.Add(scaler.GetInstanceID())) look = true;
        if (!look) return;
        var graphics = UnityEngine.Object.FindObjectsOfType<Graphic>();
        foreach (var scaler in scalers)
        {
            if (scaler.uiScaleMode != CanvasScaler.ScaleMode.ScaleWithScreenSize) continue;
            var canvas = scaler.GetComponent<Canvas>();
            if (canvas == null || !canvas.isRootCanvas || canvas.renderMode == RenderMode.WorldSpace) continue;
            int id = scaler.GetInstanceID();
            State st;
            if (!states.TryGetValue(id, out st))
                states[id] = st = new State { original = scaler.referenceResolution };

            var mine = new List<Graphic>();
            int signature = 17;
            foreach (var g in graphics)
            {
                if (g.canvas == null || g.canvas.rootCanvas.GetInstanceID() != canvas.GetInstanceID()) continue;
                if (g.color.a < 0.05f) continue;
                mine.Add(g);
                signature = signature * 31 + g.GetInstanceID();
            }
            if (mine.Count == 0) continue;
            if (signature == st.signature) continue;     // same things shown
            st.signature = signature;
            float f = Fit(scaler, st.original, mine);
            if (Mathf.Abs(f - st.factor) > 0.01f)
                JanusShiftPlugin.Logger.LogInfo("UI scale " + scaler.gameObject.name + ": " + f.ToString("0.00"));
            st.factor = f;
            Apply(scaler, st.original, f);
        }
    }

    static void Apply(CanvasScaler scaler, Vector2 original, float factor)
    {
        scaler.referenceResolution = original / factor;
        scaler.Handle();
        Canvas.ForceUpdateCanvases();
    }

    float Fit(CanvasScaler scaler, Vector2 original, List<Graphic> graphics)
    {
        Apply(scaler, original, 1f);
        var baseline = new float[graphics.Count];
        for (int i = 0; i < graphics.Count; i++) baseline[i] = Outside(graphics[i], true);
        var texts = new List<TMPro.TMP_Text>();
        foreach (var g in graphics)
        {
            var t = g.TryCast<TMPro.TMP_Text>();
            if (t != null && !string.IsNullOrEmpty(t.text)) texts.Add(t);
        }
        // pairs of texts that don't touch at the game's own size
        var apart = new List<TMPro.TMP_Text[]>();
        for (int i = 0; i < texts.Count; i++)
            for (int j = i + 1; j < texts.Count; j++)
                if (!Overlap(texts[i], texts[j])) apart.Add(new[] { texts[i], texts[j] });
        float lo = 1f, hi = want;
        if (Fits(scaler, original, graphics, baseline, apart, want)) return want;
        for (int step = 0; step < 5; step++)
        {
            float mid = (lo + hi) / 2f;
            if (Fits(scaler, original, graphics, baseline, apart, mid)) lo = mid; else hi = mid;
        }
        return lo;
    }

    bool Fits(CanvasScaler scaler, Vector2 original, List<Graphic> graphics, float[] baseline,
              List<TMPro.TMP_Text[]> apart, float factor)
    {
        Apply(scaler, original, factor);
        for (int i = 0; i < graphics.Count; i++)
            if (baseline[i] >= 0f && Outside(graphics[i], false) > baseline[i] * factor + 4f) return false;
        foreach (var pair in apart)
            if (Overlap(pair[0], pair[1])) return false;
        return true;
    }

    // Do the two texts' drawn characters (not their boxes) cover each other?
    static bool Overlap(TMPro.TMP_Text a, TMPro.TMP_Text b)
    {
        Rect x = Drawn(a), y = Drawn(b);
        return x.width > 0 && y.width > 0 && x.xMin < y.xMax - 2f && y.xMin < x.xMax - 2f
               && x.yMin < y.yMax - 2f && y.yMin < x.yMax - 2f;
    }

    static Rect Drawn(TMPro.TMP_Text t)
    {
        var bounds = t.textBounds;
        var tr = t.rectTransform;
        var canvas = t.canvas.rootCanvas;
        var camera = canvas.renderMode == RenderMode.ScreenSpaceOverlay ? null : canvas.worldCamera;
        if (bounds.size.x <= 0f || bounds.size.x > 100000f) return new Rect();
        Vector2 a = RectTransformUtility.WorldToScreenPoint(camera, tr.TransformPoint(bounds.min));
        Vector2 b = RectTransformUtility.WorldToScreenPoint(camera, tr.TransformPoint(bounds.max));
        return Rect.MinMaxRect(Mathf.Min(a.x, b.x), Mathf.Min(a.y, b.y), Mathf.Max(a.x, b.x), Mathf.Max(a.y, b.y));
    }

    // Pixels of the graphic beyond the screen's edges; -1 = doesn't count
    // (a background as big as the screen, or something far off it).
    static float Outside(Graphic g, bool atOwnSize)
    {
        var t = g.rectTransform;
        var canvas = g.canvas.rootCanvas;
        var camera = canvas.renderMode == RenderMode.ScreenSpaceOverlay ? null : canvas.worldCamera;
        Rect r = t.rect;
        Vector2 a = RectTransformUtility.WorldToScreenPoint(camera, t.TransformPoint(new Vector3(r.xMin, r.yMin, 0f)));
        Vector2 b = RectTransformUtility.WorldToScreenPoint(camera, t.TransformPoint(new Vector3(r.xMax, r.yMax, 0f)));
        float x0 = Mathf.Min(a.x, b.x), x1 = Mathf.Max(a.x, b.x), y0 = Mathf.Min(a.y, b.y), y1 = Mathf.Max(a.y, b.y);
        float w = Screen.width, h = Screen.height;
        // judged at the game's own size only: a wide title that grows past the
        // edges must still count
        if (atOwnSize && (x1 - x0 > w * 0.85f || y1 - y0 > h * 0.85f)) return -1f;
        if (atOwnSize && (x1 < 0f || x0 > w || y1 < 0f || y0 > h)) return -1f;
        return Mathf.Max(Mathf.Max(-x0, x1 - w), Mathf.Max(Mathf.Max(-y0, y1 - h), 0f));
    }
}

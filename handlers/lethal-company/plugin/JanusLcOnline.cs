// JanusLcOnline: a BepInEx 5 plugin for Lethal Company under Janus.
//
// Every start, Lethal Company asks ONLINE or LAN (and on a profile's first
// start walks through setup panels: gamma, ...). Janus's instances play
// together through (emulated) Steam, i.e. ONLINE, so this plugin skips the
// setup panels and chooses ONLINE by itself, as soon as the screen is up:
// PreInitSceneScript.SkipToFinalSetting() + ChooseLaunchOption(true).
// JANUS_LC_LAUNCH=lan picks LAN instead, =ask leaves the screen alone.
// Also closes the "Welcome to Version N" news panel on the main menu.
using System;
using System.Collections;
using System.Reflection;
using BepInEx;
using HarmonyLib;
using UnityEngine;

namespace JanusLcOnline
{
    [BepInPlugin("org.janus.lconline", "Janus LC Online", "1.0")]
    public class JanusLcOnline : BaseUnityPlugin
    {
        internal static string Mode = "online";
        internal static BepInEx.Logging.ManualLogSource Log;

        void Awake()
        {
            Log = Logger;
            var m = Environment.GetEnvironmentVariable("JANUS_LC_LAUNCH");
            if (!string.IsNullOrEmpty(m)) Mode = m.ToLowerInvariant();
            Logger.LogInfo("launch mode: " + Mode);
            if (Mode != "ask") new Harmony("org.janus.lconline").PatchAll(typeof(JanusLcOnline).Assembly);
        }

        internal static IEnumerator Choose(PreInitSceneScript s)
        {
            yield return new WaitForSecondsRealtime(0.5f);
            if (s == null) yield break;
            try
            {
                s.SkipToFinalSetting();
                s.ChooseLaunchOption(Mode != "lan");
                Log.LogInfo("chose " + (Mode != "lan" ? "ONLINE" : "LAN"));
            }
            catch (Exception e) { Log.LogWarning("launch option: " + e.Message); }
        }
    }

    // The "Welcome to Version N" news panel over the main menu: closed.
    [HarmonyPatch(typeof(MenuManager), "Start")]
    static class NewsPatch
    {
        static void Postfix(MenuManager __instance)
        {
            __instance.StartCoroutine(Close(__instance));
        }

        static IEnumerator Close(MenuManager m)
        {
            for (int i = 0; i < 20 && m != null; i++)
            {
                yield return new WaitForSecondsRealtime(0.25f);
                if (m.NewsPanel != null && m.NewsPanel.activeSelf)
                {
                    m.NewsPanel.SetActive(false);
                    JanusLcOnline.Log.LogInfo("closed the news panel");
                    yield break;
                }
            }
        }
    }

    [HarmonyPatch(typeof(PreInitSceneScript), "Start")]
    static class StartPatch
    {
        static void Postfix(PreInitSceneScript __instance)
        {
            __instance.StartCoroutine(JanusLcOnline.Choose(__instance));
        }
    }
}

// JanusUiLoader: a BepInEx 6 (IL2CPP) plugin that loads Janus's native UI
// fit for IL2CPP Unity games (src/il2cpp_uiscale, janus_uiscale.dll) into
// Megabonk. That DLL does everything itself (it waits for GameAssembly.dll
// and fits every uGUI canvas up to $JANUS_UI_SCALE); it only needs to be
// loaded, which BepInEx 6 — already there for BonkSquad — can do.
using System;
using System.IO;
using System.Runtime.InteropServices;
using BepInEx;
using BepInEx.Unity.IL2CPP;

[BepInPlugin("janus.uiloader", "Janus UI scale loader", "1.0.0")]
public class JanusUiLoader : BasePlugin
{
    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr LoadLibraryW(string path);

    public override void Load()
    {
        string dll = Path.Combine(Path.GetDirectoryName(typeof(JanusUiLoader).Assembly.Location),
                                  "janus_uiscale.dll");
        IntPtr h = LoadLibraryW(dll);
        if (h == IntPtr.Zero)
            Log.LogError("could not load " + dll + " (error " + Marshal.GetLastWin32Error() + ")");
        else
            Log.LogInfo("loaded " + dll + ", UI scale " + Environment.GetEnvironmentVariable("JANUS_UI_SCALE"));
    }
}

# Beat Buddy instrument build

The instrument retains its original VST3 class ID for project recall.

## Build on Windows x64

Create a temporary tool directory with the following contents.

- Clone [Steinberg pluginterfaces](https://github.com/steinbergmedia/vst3_pluginterfaces) as `pluginterfaces` at revision `4f547e8e102b47de4a8b8aaf343c73b700786372`.
- Extract [Microsoft.Web.WebView2 1.0.4443.33](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4443.33) into the tool directory. Keep `build/native/include/WebView2.h`, `build/native/x64/WebView2Loader.dll` and the package's root LICENSE.txt.
- Extract the x64 UCRT [LLVM-MinGW 20261215](https://github.com/mstorsjo/llvm-mingw/releases/tag/20261215) archive there with its original directory name. Compiler ZIP SHA-256 is `3a8a99a53ba23f48e8f9c41214e3170a97aeb1b0b7d9dd2eb4e2c514669a2797`.

From the release root run in PowerShell, replacing the example tool path with yours.

```powershell
$tools = 'C:\Dev\BeatBuddyTools'
.\native-plugin\instrument\build.ps1 -ToolRoot $tools
& "$tools\BeatBuddyCheck.exe" (Resolve-Path .\BeatBuddy.vst3\Contents\x86_64-win\BeatBuddy.vst3).Path --editor
```

The build copies studio files and license notices into the bundle, compiles both native binaries and runs the audio smoke host. Run it again after changing the standalone app so the embedded resources stay current. The optional editor check creates a hidden host and waits for a WebView2 project restore acknowledgement. It requires Node.js and WebView2.

## Runtime

The [VST3 interfaces](https://github.com/steinbergmedia/vst3_pluginterfaces) expose one combined instrument/controller, event input and stereo output. The audio callback uses a fixed voice pool. Score parsing and retirement happen outside the audio callback. The editor runs in a separate process with its own [WebView2 message loop](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/threading-model). A per-instance shared mapping carries transport values and a bounded score plus project snapshot. No configuration credentials are part of the score.

Test the actual target DAW separately for drag acceptance, audio routing, transport reporting and FLP recalls. The smoke host cannot verify those host-specific behaviors.

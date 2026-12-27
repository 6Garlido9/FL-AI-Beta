# Beat Buddy 1.1.2

A VST3 instrument and standalone beat maker for Windows and macOS by [Garlido](https://garlido.com/). Make a beat offline, bring your own drums, and take a loop into FL Studio. No account or API key is needed for the beat maker.

[Download Beat Buddy 1.1.2 for Windows x64](https://github.com/6Garlido9/FL-AI-Beta/releases/download/v1.1.2/Beat-Buddy-v1.1.2.zip)

[Download the macOS beta for Apple silicon and Intel](https://github.com/6Garlido9/FL-AI-Beta/releases/download/v1.1.2/Beat-Buddy-v1.1.2-macOS-beta.zip)

## AI usage controls

- Open **AI settings → Daily AI limit** to see how many requests you've used. The default is 10 attempts per UTC day across Studio windows, plug-ins and providers under the same computer account. Choose 0 to pause sends or set a limit of 5, 10, 20 or 50. Changing limits keeps today's count.
- Studio asks before sending by default. Cancelling and offline tools use no requests. Model lists, connection tests, local AI endpoints and failed attempts count even if the provider charges nothing. Sends are spaced at least two seconds apart and Studio never retries automatically.
- The counter resets at 00:00 UTC. Your home folder's `.beat-buddy/usage.json` stores the date, last send time, count and limit. Other computers and apps have separate usage.
- Each tool limits reply length. OpenRouter defaults to Economy with [routing price limits](https://openrouter.ai/docs/guides/routing/provider-selection) of $1 per million input tokens and $4 per million output tokens. If no route matches, try another model. The counter cannot guarantee a bill amount. For a monetary ceiling, set a [key spending limit](https://openrouter.ai/docs/guides/overview/auth/management-api-keys) with your provider where available.

## Privacy and file checks

- **AI settings → Clear key & chat** clears the key field and current conversation, including unsent chat text. Pending replies are discarded. Previously sent requests may still be processed by the provider. Revealed keys hide after ten seconds or when Studio loses focus.
- AI requests use a same-origin check and a marker generated each time the local server starts. If you restart the server, save your work and reopen the Studio page. This is a browser safeguard, not authentication against other programs on your computer.
- Project imports are limited to 16 MiB and kit imports to 4 MiB. Use standard PCM or floating-point WAVs up to 24 MiB. If an older sample no longer imports, convert it to a 16-bit PCM WAV.
- Download the [SHA-256 checksums](https://github.com/6Garlido9/FL-AI-Beta/releases/download/v1.1.2/SHA256SUMS-v1.1.2.txt) for the two release ZIPs. Compare the output of `Get-FileHash .\Beat-Buddy-v1.1.2.zip` in PowerShell or `shasum -a 256 Beat-Buddy-v1.1.2-macOS-beta.zip` in Terminal with the corresponding entry before installing. Checksums help detect changed downloads. They do not replace trusted publisher signing.

## Mac beta

> **THIS IS IN BETA AND VERY LIKELY BROKEN**
>
> Start with an empty session or a copy of your project. Save your work before closing the studio.

Requires macOS 13 or later and [Node.js 22 or newer](https://nodejs.org/). Download the official macOS installer for your Mac and extract the entire **macOS beta ZIP** linked above. The plug-in looks for Node at `/usr/local/bin/node` or `/opt/homebrew/bin/node`.

- **Standalone** — double-click `Start Beat Buddy.command` and leave Terminal open. If needed, open Terminal in the extracted folder and run `node Studio/server.mjs`. Open the local link printed there if your browser doesn't open automatically. Press Control+C to stop.
- **FL Studio** — quit FL Studio. In Finder press Command+Shift+G, enter `~/Library/Audio/Plug-Ins/VST3/` and copy the entire `BeatBuddy.vst3` bundle there. Create the VST3 folder if needed. Reopen FL Studio, choose **Options → Manage plugins → Find installed plugins**, and add **Beat Buddy** as an instrument.
- **Compatibility** — the Mac package includes a universal VST3 and a browser-based studio. Use **Export MIDI** for file transfer. There is no Audio Unit build. The VST3 is ad hoc signed and has not been notarized by Apple. If macOS blocks it, use the standalone command in Terminal.

To rebuild from source on a Mac with Xcode command line tools, run `bash mac/build.sh "$HOME/Downloads"`. The main repository's prebuilt bundle is for Windows. Mac users should use the dedicated release asset above.

## Windows setup

1. Install [64-bit Node.js 22 or newer](https://nodejs.org/) in its default location. Extract the entire ZIP.
2. **Standalone** — double-click `start.cmd`. Keep the command window open during your session. Press Ctrl+C there to stop the local server.
3. **FL Studio** — close FL Studio, then run `Install-FLAI.cmd` as administrator. The editor needs Microsoft Edge WebView2 Runtime and Node at `C:\Program Files\nodejs\node.exe`. Scan in **Options → Manage plugins → Find installed plugins**. Add **Beat Buddy** as an instrument from the Channel Rack. No separate server launch is needed.
4. Choose **Jungle** and press **Make a beat**. Press **Preview** to listen. If **Play with host** is on, set FL Studio to 165 BPM for this example.

## Bring your own drums

Open **Drum kit & breaks → Add folder** or **Add WAVs**. Unzip packs first. Beat Buddy looks at up to 512 WAV files and matches recognizable file or folder names to kick, snare, clap, closed hat, open hat and tom. Pick another file from any pad and use its play button to audition it. Unmatched pads keep their previous sounds. Use **Restore built-in drums** before switching packs if you want a fresh start.

For individual hits from a break, open **Cut hits from a drum loop**. Pick a loop and try 16 equal slices per bar. Listen to different slice numbers and assign the hits you like. Slicing uses a fixed grid, so trim any silence at the start of the loop first. Each file can be up to 24 MiB. Each selected hit or slice can be up to three seconds.

**Save kit** writes a reusable `.kit.json`. **Save project** and VST3 state include the six active drum sounds as mono 44.1 kHz PCM16 where customized. The folder itself stays local. Reopen it to browse unassigned samples again. Save a project before closing the standalone window. Only share exported kits or projects if you want to share the embedded sounds too.

## Sync a drum break

1. Open **Drum kit & breaks → Add WAVs** and select a trimmed 4/4 break starting on the downbeat. Pick the WAV under **Play a whole break**. Check the original length (1, 2, 4 or 8 bars). A 2.91-second break at 165 BPM is two bars. The estimate uses filename hints and duration, so correct it if the tempo looks doubled or halved.
2. **Sync to beat** fits the break to the current beat, adding a drum lane if needed. The drum mixer controls the loop. Each bar with drum notes plays the break once at the corresponding position. Clear a bar to mute it or choose **Use drum notes instead** to return to individual hits. A synced loop replaces programmed drum audio. MIDI still exports the notes.
3. **Build song around break** creates a fresh arrangement using the selected key, scale and style. The bass follows detected accents on a sixteenth-note grid. Pick 16, 32 or 64 bars. FL Studio supplies the tempo when synced. Otherwise type your own tempo or use the loop’s estimated tempo.
4. Save the project to keep the loop. The standalone kit export contains individual hits only. WAV export includes the audible loop.

Use a 0.5–24 second WAV under 24 MiB. Loops are stored as mono 32 kHz PCM16. Playback speed and pitch change together. Trim silence before importing. Very dense projects with long custom sounds can exceed the 8 MiB host state limit, so save a separate project file if warned.

## Finish a track

- Select a lane to edit notes or tap drum steps. Lock tracks you like before trying another pattern. Change the key, scale, bars, swing and instruments under **Key, tracks & description**.
- Use the mixer to adjust level, stereo placement, mute and solo. Turn a pattern into a 16, 32 or 64 bar arrangement with **Song builder**. Save the original before replacing a project.
- **Export WAV** captures the stereo preview. **Export MIDI** or **Drag MIDI** transfers notes for your own instruments. Custom hits play in both engines, but the native synth, built-in drums and mix may sound different from the preview.
- **Play with host** follows the host transport and tempo. **Native loop** plays through the plug-in output while the host is stopped and processing audio. Incoming MIDI channel 10 plays drums. Other channels play a lead.

## Other tools

**Idea Signal** sends ideas to Beat Lab or Lyrics Lab. **Music School** has seven offline topics at three levels. **Lyrics Lab** lets you write and save a text draft. **Plugin Forge** offers build guides for sounds and effects. **Producer Chat** answers production questions using the selected model.

Online features are optional. Open **AI settings**, choose a provider, enter its key if required and select a text model. OpenRouter generation needs Structured Outputs support. Test Connection checks basic chat only. Requests may incur provider charges. Use only a trusted custom endpoint. Your selected provider receives your prompt and relevant settings. Chat includes up to two previous exchanges and the new message within 4,000 characters. Credentials, chat and lyric drafts are excluded from project saves. Copy or save lyrics before closing the session.

## Development

Run `npm test` with Node.js 22 or newer. No npm dependencies are required. The standalone app lives in `public/` with `server.mjs`, `budget.mjs` and `ai-client.mjs`. See [the native build guide](native-plugin/instrument/README.md) to rebuild the included Windows bundle and refresh its embedded Studio files.

This is an independent project. See [third-party notices](THIRD-PARTY-NOTICES.txt) for bundled components.

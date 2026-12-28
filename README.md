# Beat Buddy 1.5.0

A VST3 instrument and standalone beat maker for Windows and macOS by [Garlido](https://garlido.com/). Make a beat offline, bring your own drums, and take a loop into FL Studio. No account or API key is needed for the beat maker.

[Windows x64 setup](https://github.com/6Garlido9/FL-AI-Beta/releases/download/v1.5.0/Beat-Buddy-v1.5.0-Windows-Setup.exe) · [Mac beta installer](https://github.com/6Garlido9/FL-AI-Beta/releases/download/v1.5.0/Beat-Buddy-v1.5.0-macOS-beta.pkg) · [Installer checksums](https://github.com/6Garlido9/FL-AI-Beta/releases/download/v1.5.0/SHA256SUMS-v1.5.0.txt)

Download only the installer for your system. Close your DAW before installing. After setup, you can delete the EXE or PKG. Keep your own projects, samples and any files you saved inside an older download folder. Both installers are unsigned, so your system may warn you or block them. [Manual ZIP downloads](https://github.com/6Garlido9/FL-AI-Beta/releases/tag/v1.5.0) are still available.

## Sound library in 1.5.0

1. Make a beat or open a blank pattern. Open **Sound library**, select the track, then search or browse. **Hear sound** auditions the instrument. **Use on track** assigns it. **Genre default** restores the suggested sound.
2. Open **Shape this track** for attack, release, brightness, warmth, detune, drive, glide, room, delay and stereo width. Drums hide the melodic envelope and glide controls. Custom hits override matching pads, and a synced break owns the drums until removed.
3. Save your Beat Buddy project or DAW session. Presets, controls and assigned samples travel with the project. Internal Preview, WAV and native playback use the same source samples. Mixing, effects tails and dynamics can differ. The VST3 snapshot is limited to 8 MiB including patterns, kits and breaks. If you hit the limit, save a JSON copy and reduce the sample load before closing the DAW.

**Included offline** — 22 synthesized voices, nine electronic drum kits and three recorded instruments (upright piano, pizzicato strings and a concert percussion kit). Try Jungle for hammer keys, a mist pad and Reese bass, or Trap for FM bell and 808. The guitars and textures are synthesized.

**Optional packs** — open **Sound library → Get more sounds**. Each download adds five sounds. Breakbeat, Underground, After-Hours and Dreamscape are preset collections. Organic includes recorded harp, flute, violin section, trumpet and cello section. Downloads are checked against SHA-256 hashes and stored under your home folder in `.beat-buddy/sounds`. No AI key or provider request is involved. If GitHub is unavailable in Studio, download the corresponding `.bbpack.json` from the [release](https://github.com/6Garlido9/FL-AI-Beta/releases/tag/v1.5.0) and choose it under **Add your own instrument**.

**Imports** — select a pitched WAV and set its original note (C4 is MIDI 60). For uncompressed SF2, choose an instrument from the bank. For SFZ, select the definition and its WAVs together or choose the folder. Referenced WAVs need distinct file names. This compact sampler reads one velocity layer, up to 32 key regions and simple sustain loops. It does not interpret full SF2 preset effects, SFZ scripts or round robins. Samples are mixed to mono at 22.05 kHz and shortened to fit a bank (about 20 seconds total, at most six seconds per region). Imported sounds are available for this session. Assign and save them before closing.

The recorded material comes from [VSCO Community Edition](https://github.com/sgossner/VSCO-2-CE) under CC0. See the [credits](THIRD-PARTY-NOTICES.txt).

## Play other instruments

Open **Beat Buddy VST3 → Instruments** after generating a beat. Each track can use Beat Buddy, one of 16 MIDI channels, or the shared hosted instrument. Use **Native loop** or the DAW transport with **Play with host** enabled. The browser preview, standalone Studio and WAV export use the internal sounds. Record or render in your DAW to include external audio. A synced WAV break stays on its audio lane.

### FL Studio stock instruments

1. Load [Patcher](https://www.image-line.com/fl-studio-learning-content/fl-studio-online-manual/html/plugins/Patcher.htm) as an instrument. Add Beat Buddy and a stock instrument such as FLEX. Choose a preset in FLEX.
2. Connect Beat Buddy’s green event output to FLEX’s event input. Connect each instrument’s audio to **To FL Studio**. If the event port is hidden, check the plugin’s output menu and wrapper MIDI settings. Avoid a feedback connection.
3. Choose **MIDI 1** for the melody and press **Native loop**. The melody should now play through FLEX. MIDI tracks silence the corresponding built-in part. If the host does not expose VST3 note output, drag the track’s MIDI to the destination piano roll or export MIDI instead.
4. To split multiple channels, try [VFX Color Mapper](https://www.image-line.com/fl-studio-learning/fl-studio-online-manual-de/html/plugins/VFX%20Color%20Mapper.htm) between the output and your instruments. Check the note colors and drum pad mappings in FL. Stock instruments remain in FL Studio. These routing steps have not been verified in a live FL Studio session.

### Host a VST3 instrument (experimental)

Save your DAW project first. Choose **Load VST3** and select a trusted, installed instrument. On Windows, for a bundle open **Contents → x86_64-win** and select the inner .vst3 file. On Mac select the .vst3 bundle. Choose **Hosted VST3** for the desired track. Use **Open editor** to select a sound when the plugin provides a compatible interface.

- One instrument per Beat Buddy instance. The host targets a single stereo output, no audio inputs, note events and 32-bit processing. Multi-output instruments, shells, advanced controller features, dynamic resizing and latency compensation are unsupported. Compatibility varies.
- Guest plugins execute inside your DAW and can crash it. Only load plugins from trusted sources. Beat Buddy saves track destinations but does not embed guest binaries or presets. Save your preset in the guest and reload the plugin and sound after reopening the project. An empty hosted slot plays built-in sounds.
- Use the destination instrument for panning and final levels. Track volume affects note velocity. No external plugin licenses or sounds are included.

## AI usage controls

- Open **AI settings → Daily AI limit** to see how many requests you've used. The default is 10 attempts per UTC day across Studio windows, plug-ins and providers under the same computer account. Choose 0 to pause sends or set a limit of 5, 10, 20 or 50. Changing limits keeps today's count.
- Studio asks before sending by default. Cancelling and offline tools use no requests. Model lists, connection tests, local AI endpoints and failed attempts count even if the provider charges nothing. Sends are spaced at least two seconds apart and Studio never retries automatically.
- The counter resets at 00:00 UTC. Your home folder's `.beat-buddy/usage.json` stores the date, last send time, count and limit. Other computers and apps have separate usage.
- Each tool limits reply length. OpenRouter defaults to Economy with [routing price limits](https://openrouter.ai/docs/guides/routing/provider-selection) of $1 per million input tokens and $4 per million output tokens. If no route matches, try another model. The counter cannot guarantee a bill amount. For a monetary ceiling, set a [key spending limit](https://openrouter.ai/docs/guides/overview/auth/management-api-keys) with your provider where available.

## Privacy and file checks

- **AI settings → Clear key & chat** clears the key field and current conversation, including unsent chat text. Pending replies are discarded. Previously sent requests may still be processed by the provider. Revealed keys hide after ten seconds or when Studio loses focus.
- AI requests use a same-origin check and a marker generated each time the local server starts. If you restart the server, save your work and reopen the Studio page. This is a browser safeguard, not authentication against other programs on your computer.
- Project imports are limited to 16 MiB and kit imports to 4 MiB. Use standard PCM or floating-point WAVs up to 24 MiB. If an older sample no longer imports, convert it to a 16-bit PCM WAV.
- Download the [SHA-256 checksums](https://github.com/6Garlido9/FL-AI-Beta/releases/download/v1.5.0/SHA256SUMS-v1.5.0.txt) for installers, ZIPs and packs. Compare the output of `Get-FileHash .\Beat-Buddy-v1.5.0.zip` in PowerShell or `shasum -a 256 Beat-Buddy-v1.5.0-macOS-beta.zip` in Terminal with the corresponding entry before installing. Checksums help detect changed downloads. They do not replace trusted publisher signing.

## Mac beta

> **THIS IS IN BETA AND VERY LIKELY BROKEN**
>
> Start with an empty session or a copy of your project. Save your work before closing the studio.

Requires macOS 13 or later and [Node.js 22 or newer](https://nodejs.org/). Install Node using its official macOS installer. The plug-in looks for Node at `/usr/local/bin/node` or `/opt/homebrew/bin/node`.

1. Open the Beat Buddy Mac beta PKG. It installs for your account in `~/Library/Audio/Plug-Ins/VST3/BeatBuddy.vst3` and adds `~/Applications/Beat Buddy.command`.
2. In FL Studio choose **Options → Manage plugins → Find installed plugins**. For standalone use, open the command in your home Applications folder and keep Terminal open. Press Control+C to stop.
3. To uninstall, quit your DAW and Studio and move the two installed items above to the Trash.
4. If the PKG is blocked, extract the Mac beta ZIP. Copy the entire VST3 bundle to the folder above or run `node Studio/server.mjs` in the extracted folder for standalone use. Keep the ZIP's extracted Studio files if you use that standalone option.

- **Compatibility** — the Mac package includes a universal VST3 and a browser-based studio. Use **Export MIDI** for file transfer. There is no Audio Unit build. The VST3 is ad hoc signed and has not been notarized by Apple. If macOS blocks it, use the standalone command in Terminal.

To rebuild from source on a Mac with Xcode command line tools, run `bash mac/build.sh "$HOME/Downloads"`. The main repository's prebuilt bundle is for Windows. Mac users should use the dedicated release asset above.

## Windows setup

1. Install [64-bit Node.js 22 or newer](https://nodejs.org/) in its default Program Files folder. The editor also needs Microsoft Edge WebView2 Runtime.
2. Run **Beat-Buddy-v1.5.0-Windows-Setup.exe**. Approve installation into the shared VST3 folder. The installed instrument and standalone shortcut share one copy of Studio inside `C:\Program Files\Common Files\VST3\BeatBuddy.vst3`.
3. In FL Studio choose **Options → Manage plugins → Find installed plugins** and add **Beat Buddy** from the Channel Rack. For standalone use, open **Beat Buddy** in the Start menu and leave the console open. Press Ctrl+C to stop.
4. Choose **Jungle** and press **Make a beat**. Press **Preview** to listen. If **Play with host** is on, set FL Studio to 165 BPM for this example.

To uninstall, close Studio and your DAW, then remove Beat Buddy in **Settings → Apps → Installed apps**. If you prefer the original ZIP, extract it and run `Install-FLAI.cmd` as administrator for the plugin. The ZIP's `start.cmd` requires the extracted files.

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

To regenerate the factory samples, run `python tools/prepare-banks.py` from the source directory with NumPy installed and a local copy of the pinned VSCO archive as its argument. Then run `node tools/build-packs.mjs build/organic.json <empty-output-folder>`. Recheck the hashes in `server.mjs` before publishing changed assets.

To package Windows, build the VST3 first, then run `installer/build.ps1 -Compiler <path-to-ISCC.exe> -Checker <path-to-BeatBuddyCheck.exe> -Destination <existing-output-folder>` with Inno Setup 6.7.4. The script tests installation in a temporary directory, including launching Studio and uninstalling. The Mac build produces both the ZIP and the per-user PKG.

Run `npm test` with Node.js 22 or newer. No npm dependencies are required. The standalone app lives in `public/` with `server.mjs`, `budget.mjs` and `ai-client.mjs`. See [the native build guide](native-plugin/instrument/README.md) to rebuild the included Windows bundle and refresh its embedded Studio files.

This is an independent project. See [third-party notices](THIRD-PARTY-NOTICES.txt) for bundled components.

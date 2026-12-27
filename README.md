# Beat Buddy 1.0.0

A Windows VST3 instrument and standalone beat maker by [Garlido](https://garlido.com/). Make a beat offline, bring your own drums, and take a loop into FL Studio. No account or API key is needed for the beat maker.

[Download Beat Buddy 1.0.0 for Windows x64](https://github.com/6Garlido9/FL-AI/archive/refs/tags/v1.0.0.zip)

## Start here

1. Install [64-bit Node.js 22 or newer](https://nodejs.org/) in its default location. Extract the entire ZIP.
2. **Standalone** — double-click `start.cmd`. Keep the command window open during your session. Press Ctrl+C there to stop the local server.
3. **FL Studio** — close FL Studio, then run `Install-FLAI.cmd` as administrator. The editor needs Microsoft Edge WebView2 Runtime and Node at `C:\Program Files\nodejs\node.exe`. Scan in **Options → Manage plugins → Find installed plugins**. Add **Beat Buddy** as an instrument from the Channel Rack. No separate server launch is needed.
4. Choose **Jungle** and press **Make a beat**. Press **Preview** to listen. If **Play with host** is on, set FL Studio to 165 BPM for this example.

## Bring your own drums

Open **My drum kit → Add folder** or **Add WAVs**. Unzip packs first. Beat Buddy looks at up to 512 WAV files and matches recognizable file or folder names to kick, snare, clap, closed hat, open hat and tom. Pick another file from any pad and use its play button to audition it. Unmatched pads keep their previous sounds. Use **Restore built-in drums** before switching packs if you want a fresh start.

For a drum break, open **Cut hits from a drum loop**. Pick a loop and try 16 equal slices per bar. Listen to different slice numbers and assign the hits you like. Slicing uses a fixed grid, so trim any silence at the start of the loop first. Each file can be up to 24 MiB. Each selected hit or slice can be up to three seconds.

**Save kit** writes a reusable `.kit.json`. **Save project** and VST3 state include the six active drum sounds as mono 44.1 kHz PCM16 where customized. The folder itself stays local. Reopen it to browse unassigned samples again. Save a project before closing the standalone window. Only share exported kits or projects if you want to share the embedded sounds too.

## Finish a track

- Select a lane to edit notes or tap drum steps. Lock tracks you like before trying another pattern. Change the key, scale, bars, swing and instruments under **Key, tracks & description**.
- Use the mixer to adjust level, stereo placement, mute and solo. Turn a pattern into a 16, 32 or 64 bar arrangement with **Song builder**. Save the original before replacing a project.
- **Export WAV** captures the stereo preview. **Export MIDI** or **Drag MIDI** transfers notes for your own instruments. Custom hits play in both engines, but the native synth, built-in drums and mix may sound different from the preview.
- **Play with host** follows the host transport and tempo. **Native loop** plays through the plug-in output while the host is stopped and processing audio. Incoming MIDI channel 10 plays drums. Other channels play a lead.

## Other tools

**Idea Signal** sends ideas to Beat Lab or Lyrics Lab. **Music School** has seven offline topics at three levels. **Lyrics Lab** lets you write and save a text draft. **Plugin Forge** offers build guides for sounds and effects. **Producer Chat** answers production questions using the selected model.

Online features are optional. Open **AI settings**, choose a provider, enter its key if required and select a text model. OpenRouter generation needs Structured Outputs support. Test Connection checks basic chat only. Requests may incur provider charges. Use only a trusted custom endpoint. Your selected provider receives your prompt and relevant settings. Chat includes up to five previous exchanges and the new message. Credentials, chat and lyric drafts are excluded from project saves. Copy or save lyrics before closing the session.

## Development

Run `npm test` with Node.js 22 or newer. No npm dependencies are required. The standalone app lives in `public/` with `server.mjs` and `ai-client.mjs`. See [the native build guide](native-plugin/instrument/README.md) to rebuild the included Windows bundle and refresh its embedded Studio files.

This is an independent project. See [third-party notices](THIRD-PARTY-NOTICES.txt) for bundled components.

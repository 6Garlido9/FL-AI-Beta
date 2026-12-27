# Beat Buddy

**FL//AI (Beat Buddy) is a Windows VST3 bridge and local producer companion for beat ideas, producer chat, music lessons, lyric drafts, plug-in blueprints, and editable MIDI.**

FL//AI opens in FL Studio as a native VST3 mixer effect with a cyberpunk-inspired editor. Set a BPM and click **Open FL//AI Studio** to open the companion in your browser with that tempo. Use Beat Lab to create a melody, chords, bass, and drums, preview them, and export editable MIDI. Idea Signal suggests styles, BPM, keys, grooves, and sound palettes. Producer Chat is a conversational studio partner for beatmaking, FL Studio steps, music theory, lyrics, and sound ideas; it keeps up to the last 12 turns in the current tab. Music School teaches production concepts with exercises. Lyrics Lab drafts original lyrics from a theme. Plugin Forge designs a control panel and FL Studio build recipe for a sound you want to make. Offline sketches, quick lessons, starter plug-in blueprints, and idea cards work without an API key.

## Try it

1. Install [Node.js 22 or newer](https://nodejs.org/).
2. Extract this ZIP to a folder such as `Documents\BeatBuddyAI`.
3. Double-click `start.cmd`. Beat Buddy opens in your browser. Keep the command window open while you use the companion and VST3 bridge.
4. Click **Make a quick sketch** to try the app without an API key.
5. In **Beat Lab**, make a sketch offline or add an [OpenAI API key](https://platform.openai.com/api-keys) for AI arrangements and coaching. The key is entered in the Beat Lab panel and reused for the other AI workspaces during that session.
6. Try **Producer Chat**, **Idea Signal**, **Music School**, **Lyrics Lab**, or **Plugin Forge** from the tool tabs. AI writing and design features need the key; offline lessons, ideas, and starter designs do not.
7. Export MIDI from Beat Lab and drag the `.mid` into FL Studio’s Piano Roll or Playlist. Use the plug-in recipe or blueprint to recreate the suggested sound with your own FL Studio tools.

## Use the FL Studio plug-in

1. Right-click `Install-FLAI.cmd` and choose **Run as administrator**. It copies the included VST3 bundle into `C:\Program Files\Common Files\VST3`. You can also copy the `FLAIAssistant.vst3` folder there manually.
2. In FL Studio, open **Options → File settings → Manage plugins** and choose **Find installed plugins**. Confirm that VST3 scanning is enabled.
3. Add **FL//AI Producer Companion** to a mixer track as an effect and open its editor.
4. Start Beat Buddy with `start.cmd`, set the plug-in's BPM, then click **Open FL//AI Studio**. The beat, lesson, idea, lyric, and sound-design tools run in the companion browser window.

The VST3 is an audio pass-through effect and launcher. It does not process or read the FL Studio project, audio, or MIDI. Its editor is inside FL Studio; the AI workspaces open in the companion browser. The companion needs Node.js 22 or newer and an API key for AI-generated content. Offline sketches, ideas, lessons, and starter designs remain available without a key.

The download does not need `npm install` or any third-party JavaScript packages. `start.cmd` runs the included local server.

The ZIP also includes `examples\Beat-Buddy-Sample.mid`, an original four-track A-minor sketch you can import into FL Studio to try the MIDI workflow right away.

## What it can do

- Create 1, 2, 4, or 8 bars in 4/4.
- Set tempo, key, scale, and swing.
- Select melody, chords, bass, and drums independently.
- Use AI to produce an original arrangement and short production notes.
- Make an offline rule-based sketch with no network request.
- Recommend BPM, a tempo range, swing, and musical feel from the prompt, with an offline quick-pick mode.
- Build track-specific FL Studio instrument and effect chains with reasons and practical starting settings.
- Export plug-in-chain suggestions as `.beatbuddy-recipes.json`.
- Generate three music directions with a style, BPM, key, groove, sound palette, and lyric seed; load an idea into Beat Lab.
- Chat with the FL//AI Producer persona about beats, BPM, arrangements, FL Studio steps, lyrics, production lessons, and sound choices. Recent messages stay in memory in the open browser tab and go to the AI only when you send a message.
- Learn BPM, beat programming, scales, chords, bass, arrangement, and mixing through AI lessons or offline quick guides.
- Draft original lyrics from a user-provided theme, mood, style, structure, and language; copy the draft for editing.
- Forge a sound-design blueprint with control ideas, signal flow, stock FL Studio tools, and steps to recreate it; export the JSON blueprint.
- Preview the arrangement in the browser with guide tones.
- Export a standard Type 1 MIDI file with tempo, time signature, and separate tracks.
- Save and reopen `.beatbuddy.json` project files. API keys are not included in project exports.

## API key and data

Beat Buddy binds its local server to `127.0.0.1`, and its browser page sends requests only to that local server. The key is kept in memory for the current app session, is not saved to disk, is not written to logs, and is sent to OpenAI in the HTTPS authorization header when you choose an AI feature. Producer Chat sends the recent conversation turns and current Beat Lab BPM/key/scale when you submit a message. The relevant prompt, music settings, and selected options are sent for other AI requests. Beat Buddy does not read your FL Studio project or audio.

The API key belongs to the person using the app. API usage is billed separately from ChatGPT subscriptions; see [OpenAI’s billing guide](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform). The app uses Structured Outputs to request a predictable MIDI arrangement format; see the [OpenAI documentation](https://platform.openai.com/docs/guides/structured-outputs?api-mode=responses).

## Automated tests

Run `npm test` (or `node --test`) from the project folder with Node.js 22 or newer.
No install or API key is needed. The tests cover offline sketches, project imports,
MIDI export and local HTTP requests. They start a temporary server on a free
loopback port without opening a browser. Live AI responses, browser playback
and the native plug-in in FL Studio still need separate testing.

## Distribution notes

This download is a functional beta, not a polished commercial release or `.exe` installer. The included VST3 is installable and opens the companion, but the AI workspaces themselves run in a browser. Plugin Forge creates sound-design blueprints; it does not compile custom synth plug-ins. Customers need Node.js 22+ and their own API key for AI features; offline sketching, MIDI export, quick lessons, idea cards, starter BPM/chain recommendations, and starter plug-in blueprints work without one. The current preview is a guide sound, and FL Studio instruments create the final sound after MIDI import.

Before selling publicly, finish and review the product name/brand, written licence and refund/support terms, clean-machine installation, API-key handling, model availability, MIDI import in supported FL Studio versions, and your distribution method. The working name “Beat Buddy” has not been checked for trademark availability. This project is independent and not affiliated with Image-Line or OpenAI.

## FL Studio plug-in references

The suggested stock plug-ins are based on Image-Line’s manuals for [FLEX](https://www.image-line.com/fl-studio-learning-content/fl-studio-online-manual/html/plugins/FLEX.htm), [FPC](https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/plugins/FPC.htm), [Fruity Delay 3](https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/plugins/Fruity%20Delay%203.htm), [Fruity Soft Clipper](https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/plugins/Fruity%2520Soft%2520Clipper.htm), and the [FL Studio effect plug-in list](https://www.image-line.com/fl-studio-learning-content/fl-studio-online-manual/html/effects_plugins.htm). Plug-in availability may depend on the FL Studio version and edition you own.

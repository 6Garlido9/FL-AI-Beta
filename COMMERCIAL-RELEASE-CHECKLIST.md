# Commercial release checklist

This is a usable Windows beta, not a finished commercial release. The native VST3 bundle and companion app are included; complete these items before taking customer payments:

- Decide the product name and check that it is available for your intended use.
- Test the installer, plug-in scan, editor, BPM handoff, and companion on clean Windows accounts and the FL Studio versions you plan to support.
- Make the architecture clear in product materials: the VST3 appears as a mixer effect and opens the AI workspaces in the local companion browser. It is an audio pass-through bridge; it does not process audio or read an FL Studio project.
- Describe Plugin Forge accurately: it produces sound-design blueprints and FL Studio build steps, not compiled or installable instrument plug-ins.
- Keep the bring-your-own-API-key model clear. Users need their own API account, and API charges are separate from ChatGPT subscriptions.
- Review AI beat, lyric, lesson, idea, and sound-design output across the genres you plan to promote.
- Decide how customers receive updates and support. This build has no automatic updater, account system, payment processor, or hosted API proxy.
- Write and publish your own licence, privacy notice, refund policy, and support contact.
- Review the current OpenAI API terms and supported model names before each release.
- Sign the installer and binaries, and decide how customers can identify authentic releases.
- Review the included Steinberg/VSTGUI MIT notice and any additional dependencies before distribution.

AI arrangement, idea, lesson, lyric, and blueprint requests go directly to OpenAI using the end user's key. Offline BPM and plug-in-chain suggestions, starter blueprints, idea cards, and quick lessons work without an API key. The app does not bundle a private API key.

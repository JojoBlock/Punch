<p align="center">
  <img src="assets/icon.png" width="220" alt="Punch baby monkey logo">
</p>

# Punch

**Punch is a free AI desktop agent for macOS, Windows and Linux.** Tell it what to do by voice or text. It can open apps, point to buttons, click, scroll and type across windows. Use ChatGPT through Codex, stream your screen with Gemini Live, or run local models with Ollama and Whisper.

## Download for Windows

<p>
  <a href="https://github.com/JojoBlock/Punch/releases/latest">
    <img src="https://img.shields.io/badge/Download_Punch_for_Windows-.exe_Installer-245ed5?style=for-the-badge&logo=windows" alt="Download Punch for Windows (.exe)">
  </a>
</p>

1. Download **Punch-...-win-x64-Setup.exe** from the [Latest Release](https://github.com/JojoBlock/Punch/releases/latest).
2. Double-click to install (creates a **Punch** shortcut on your Desktop and Start Menu).
3. On first launch, choose your AI provider (e.g. **Gemini Live**), paste your API key once, allow microphone/screen permissions once, and click **Save**.
4. Next time, just open **Punch**—Chat opens automatically and your listening preference is remembered.

## No wake word needed

Just type or say your command. You do **not** need to say Punch first:

- Type: `open calculator`
- Type: `label Hello`
- Say: **"Open Chrome"**

Saying "Punch" first still works too; it is simply stripped. This applies to typed commands, local voice, live streaming voice and chat desktop actions.

## Punch Chat

Punch also has a ChatGPT-style chat window. Open it from the chat button in the Punch bar or **Punch Chat** in the tray menu.

- Chat normally: ask questions, get help writing, and keep the conversation going. Replies stream in as they are written.
- Chat uses the API key you already saved in **Settings → Connection** (Gemini, OpenRouter, OpenAI, DeepSeek, Vercel or a custom API). No screen or microphone is shared in chat.
- Desktop actions need no wake word: type a known command in chat, for example `open calculator`, and Punch runs it instead of chatting.

## Setup

Same setup as the original project:

1. Install Node.js 24 and npm.
2. Clone this repository and run `npm install`.
3. Run `npm start` to launch Punch.
4. For voice control or questions about your screen, open **Settings → Connection** and pick a provider and model, for example **Gemini Live** with your own Google AI Studio API key. Paste the key only inside the app, never in chat.
5. Choose **Continue → Check all permissions**, allow microphone access, then **Start listening**.
6. Say **"Open Calculator"** to test. Use **Stop** or press **Esc** to end a session.

Try it without an account or API key: choose **Skip for now**, type `label Hello` and press Enter. A label appears on your screen. Local commands such as `open calculator`, `click`, `type Hello` and `scroll down` run on your computer.

## Build installers

```bash
npm run dist          # installer for your current platform
npm run dist:linux    # Linux AppImage + tar.gz
npm run pack          # unpacked app folder
```

Artifacts are named `Punch-<version>-<os>-<arch>`, for example `Punch-0.7.0-win-x64-Setup.exe`.

## Safety

- Punch can see your screen and hear your microphone while a voice session is active. Close private windows before starting, and use **Stop** to end sharing.
- Moving your mouse or typing while Punch works pauses it: "Paused, you took control." That is a safety feature. Increase **Settings → Preferences → Pointer tolerance** if small movements pause it too often.
- On Windows, Punch cannot control elevated (admin) windows.
- Hosted models need your own API key or eligible subscription and may charge for usage. Local commands and local models have no API fees.

## Attribution and licence

Punch is based on [Opensky](https://github.com/saadkamal/opensky) by Saad Kamal and Opensky contributors, used under the MIT License. The original copyright and licence notice are kept in [LICENSE](LICENSE). Punch is a rebranded fork with a new name, new logo; it is not affiliated with or endorsed by the Opensky project.

- Selected optimization patterns (OCR caching, compact JPEG uploads, local `find then type` shortcuts) inspired by [Valen-Team/open-skydive](https://github.com/Valen-Team/open-skydive) (Apache-2.0 License).
- Request-capture, approval-timeout-never-yes, call-craft and message-vs-ring triage patterns inspired by Twring (ideas only, no external signup; capture stays in a local file).
- Safety and convenience patterns (secret scrubbing before cloud calls, risk tiers with an 8-step budget and idle auto-off, instant local commands, reminders and a weather brief) inspired by OpenUltron (Apache-2.0 License).

## Contributing

Issues and pull requests are welcome. Run `npm run check` before submitting.

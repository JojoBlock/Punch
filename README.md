<p align="center">
  <img src="docs/banner.png" width="600" alt="TATA — Your desktop, by voice or text.">
</p>

# TATA

**TATA is a free AI desktop agent for macOS, Windows and Linux.** Tell it what to do by voice or text. It can open apps, point to buttons, click, scroll and type across windows. Use ChatGPT through Codex, stream your screen with Gemini Live, or run local models with Ollama and Whisper.

## Wake word: say TATA first

TATA only responds and works when you start with the wake word **TATA**:

- Type: `TATA open calculator`
- Type: `TATA label Hello`
- Say: **"TATA, open Chrome"**

Commands without TATA first are ignored. Typing or saying just `TATA` makes TATA reply that it is ready.

How the wake word is enforced:

- **Typed commands** are gated in the app: no TATA first, no action.
- **Local voice transcription** (Whisper) is gated the same way: speech that does not start with TATA is ignored.
- **Live streaming voice** (Gemini Live, OpenAI Realtime) sends audio directly to the model, so TATA instructs the model to stay silent and call no tools unless you say TATA first. This is model-enforced, so it is strong but not a hard local gate like typed commands.

## TATA Chat

TATA also has a ChatGPT-style chat window. Open it from the chat button in the TATA bar or **TATA Chat** in the tray menu.

- Chat normally, with no wake word: ask questions, get help writing, and keep the conversation going. Replies stream in as they are written.
- Chat uses the API key you already saved in **Settings → Connection** (Gemini, OpenRouter, OpenAI, DeepSeek, Vercel or a custom API). No screen or microphone is shared in chat.
- Desktop actions still need the wake word: start a chat message with **TATA**, for example `TATA open calculator`, and TATA runs it as a command instead of chatting.

## Setup

Same setup as the original project:

1. Install Node.js 24 and npm.
2. Clone this repository and run `npm install`.
3. Run `npm start` to launch TATA.
4. For voice control or questions about your screen, open **Settings → Connection** and pick a provider and model, for example **Gemini Live** with your own Google AI Studio API key. Paste the key only inside the app, never in chat.
5. Choose **Continue → Check all permissions**, allow microphone access, then **Start listening**.
6. Say **"TATA, open Calculator"** to test. Use **Stop** or press **Esc** to end a session.

Try it without an account or API key: choose **Skip for now**, type `TATA label Hello` and press Enter. A label appears on your screen. Local commands such as `TATA open calculator`, `TATA click`, `TATA type Hello` and `TATA scroll down` run on your computer.

## Build installers

```bash
npm run dist          # installer for your current platform
npm run dist:linux    # Linux AppImage + tar.gz
npm run pack          # unpacked app folder
```

Artifacts are named `TATA-<version>-<os>-<arch>`, for example `TATA-0.7.0-win-x64-Setup.exe`.

## Safety

- TATA can see your screen and hear your microphone while a voice session is active. Close private windows before starting, and use **Stop** to end sharing.
- Moving your mouse or typing while TATA works pauses it: "Paused, you took control." That is a safety feature. Increase **Settings → Preferences → Pointer tolerance** if small movements pause it too often.
- On Windows, TATA cannot control elevated (admin) windows.
- Hosted models need your own API key or eligible subscription and may charge for usage. Local commands and local models have no API fees.

## Attribution and licence

TATA is based on [Opensky](https://github.com/saadkamal/opensky) by Saad Kamal and Opensky contributors, used under the MIT License. The original copyright and licence notice are kept in [LICENSE](LICENSE). TATA is a rebranded fork with a new name, new logo and a TATA wake word; it is not affiliated with or endorsed by the Opensky project.

## Contributing

Issues and pull requests are welcome. Run `npm run check` before submitting.

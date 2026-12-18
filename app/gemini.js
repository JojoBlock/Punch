const WebSocket = require("ws");
const { isDeepStrictEqual } = require("node:util");
const { setTimeout: delay } = require("node:timers/promises");
const { validate, sanitizeSteps, isPausedError, isActionValidationError, FRIENDLY_ACTION_ERROR, local, asSteps } = require("./commands");
const { matchLabel, readWords } = require("./pointing");
const { isLoud } = require("./speech");
const { google, router } = require("./gemini-wire");
const { liveModels, fallbackLiveModels } = require("./providers");
const { isTransientSessionError } = require("./session-guard");

const jpeg = "data:image/jpeg;base64,";
// 2.5s between background screen frames: on slow internet, one heavy
// screenshot every second stalls Gemini Live replies.
const frameInterval = 2500;
// Slow internet: skip frames while the socket buffer is busy instead of
// piling screenshots up until "Gemini Live upload stalled".
const MAX_BUFFER_BYTES = 64 * 1024;
const STALL_TIMEOUT_MS = 25000;
const MAX_RECONNECTS = 4;
function canSendFrame(ws) {
  return !!ws && ws.readyState === 1 && (ws.bufferedAmount || 0) < MAX_BUFFER_BYTES;
}

// One capture at a time. Skip unchanged background frames.
// The last valid frame stays valid for the whole session: an empty or
// deduped capture must never throw "Missing Gemini Live screen frame"
// and kill voice. A fresh fallback capture is tried before reusing it,
// so a tool result still prefers a frame taken after the action.
class ScreenStream {
  constructor(frame, send, error, fallbackFrame) {
    this.frame = frame;
    this.send = send;
    this.error = error;
    this.fallbackFrame = fallbackFrame;
    this.lastValidFrame = null;
    this.previous = null;
    this.lastSent = -Infinity;
    this.controller = new AbortController();
  }
  onFrame(frame) {
    if (typeof frame === "string" && frame.startsWith(jpeg)) {
      this.lastValidFrame = frame;
      this.previous = frame;
      return frame;
    }
    return null;
  }
  // Fresh frame if possible: retry the normal capture once after a
  // short wait, then one instant local fallback capture, then the
  // last valid frame from this session.
  async readFrame(signal) {
    let frame = this.onFrame(await this.frame(false).catch(() => ""));
    if (frame || signal.aborted) return frame;
    if (typeof this.fallbackFrame === "function") {
      frame = this.onFrame(await this.fallbackFrame().catch(() => ""));
      if (frame || signal.aborted) return frame;
    }
    await delay(400, null, { signal }).catch(() => {});
    if (signal.aborted) return null;
    frame = this.onFrame(await this.frame(false).catch(() => ""));
    return frame || this.lastValidFrame;
  }
  close() {
    clearTimeout(this.timer);
    this.controller.abort();
    this.previous = null;
    this.lastValidFrame = null;
  }
  async update(inline = false) {
    const { signal } = this.controller;
    while (this.reading) await this.reading;
    if (signal.aborted) return;
    clearTimeout(this.timer);
    this.reading = this.capture(signal, inline);
    try {
      return await this.reading;
    } finally {
      this.reading = null;
      if (!signal.aborted && this.continuous)
        // A capture hiccup keeps the last valid frame and retries on
        // the next tick; it must never end chat/voice mid-command.
        this.timer = setTimeout(
          () => this.update().catch(() => {}),
          frameInterval,
        );
    }
  }
  async capture(signal, inline) {
    let frame = this.onFrame(
      await this.frame(this.continuous).catch(() => ""),
    );
    // Gemini's ordered content and tool responses accept an inline image.
    // This keeps a new observation tied to the exact request that needs it.
    // An empty/deduped capture falls back to a fresh local frame, then to
    // the last valid frame — it never throws the session into a loop.
    if (inline && !signal.aborted) {
      if (!frame) frame = await this.readFrame(signal);
      if (signal.aborted) return;
      if (!frame)
        throw Error("Paused · Screen frame not ready yet. Ask again.");
      return frame.slice(jpeg.length);
    }
    if (signal.aborted || !frame || this.lastSentFrame === frame) return;
    const wait = this.lastSent + frameInterval - performance.now();
    if (wait > 0) {
      // A just-completed action may still have the same view. In that case
      // we already returned above, without holding up the tool response.
      await delay(Math.ceil(wait), null, { signal }).catch(() => {});
      if (signal.aborted) return;
      frame =
        this.onFrame(await this.frame(this.continuous).catch(() => "")) ||
        frame;
    }
    if (signal.aborted || this.lastSentFrame === frame) return;
    this.send(frame.slice(jpeg.length));
    this.lastSent = performance.now();
    this.lastSentFrame = frame;
  }
}

class Gemini {
  constructor(key, callbacks, Socket = WebSocket) {
    Object.assign(this, callbacks);
    this.Socket = Socket;
    this.direct = this.provider === "gemini";
    if (!liveModels[this.provider]?.includes(this.model))
      throw Error("Choose a Gemini Live model in Settings.");
    if (
      !key ||
      (!this.direct && !key.startsWith("sk-or-")) ||
      (this.direct && key.startsWith("sk-"))
    )
      throw Error(
        this.direct
          ? "Add a Google Gemini API key in Settings."
          : "Add an OpenRouter API key in Settings.",
      );
    this.key = key;
    this.models = fallbackLiveModels(this.provider, this.model);
    this.modelIndex = 0;
    this.reconnectAttempt = 0;
    this.wire = (this.direct ? google : router)(
      key,
      this.model,
      this.preferences,
    );
    this.rate = this.wire.rate;
    this.seen = new Set();
  }
  async voiceReady() {
    await this.connect();
  }
  connect() {
    if (this.closed) return Promise.resolve();
    return (this.connection ??= this.open());
  }
  open(retry = true) {
    return new Promise((resolve, reject) => {
      const { url, headers } = this.wire;
      const ws = (this.ws = new this.Socket(url, {
        headers,
        perMessageDeflate: false,
        handshakeTimeout: STALL_TIMEOUT_MS,
      }));
      const current = () => !this.closed && ws === this.ws;
      const fail = (message, { modelAccess = false } = {}) => {
        if (!current()) return;
        // Model not available on this key: silently try the next model
        // instead of showing "Check your API key and access to ...".
        if (!this.ready && modelAccess && this.tryNextModel()) {
          this.finishConnect = null;
          this.disconnect({ keepDeadline: true });
          const next = this.open(retry);
          this.connection = next;
          resolve(next);
          return;
        }
        if (this.ready) this.fail(message);
        else {
          reject(Error(message));
          this.disconnect();
        }
      };
      const setup = () => this.send(this.wire.setup(this.handle));
      this.finishConnect = resolve;
      this.timeout = setTimeout(
        () => fail("Gemini Live connection timed out."),
        STALL_TIMEOUT_MS,
      );
      const retryHandshake = () => {
        // No session was established, so no input or action is replayed.
        this.finishConnect = null;
        this.disconnect({ keepDeadline: true });
        const retrying = delay(400).then(() =>
          this.closed || this.connection !== retrying
            ? undefined
            : this.open(false),
        );
        this.connection = retrying;
        resolve(retrying);
      };
      let opened = false;
      ws.on("open", () => {
        opened = true;
        if (current() && this.direct) setup();
      });
      ws.on("error", (error) => {
        if (!current()) return;
        // The socket URL may contain a key. Never display the raw error.
        // ws emits a code-less handshake timeout before the setup timer fires.
        if (
          !opened &&
          (error?.code === "ETIMEDOUT" ||
            error?.message === "Opening handshake has timed out")
        )
          return fail("Gemini Live connection timed out.");
        switch (error?.code) {
          case "ECONNRESET":
            if (retry && !opened) return retryHandshake();
            return fail(
              "Gemini Live connection was reset. Check your network and try again.",
            );
          case "ENOTFOUND":
          case "EAI_AGAIN":
            return fail(
              "Could not resolve the Gemini Live server. Check your network and DNS.",
            );
          default:
            fail(
              "Gemini Live connection failed. Check your network and API key.",
            );
        }
      });
      ws.on("unexpected-response", (_, res) => {
        res.resume();
        if (!current()) return;
        if (retry && res.statusCode === 503) return retryHandshake();
        fail(
          {
            401: "Check your Gemini Live provider key.",
            402: "OpenRouter needs more credits.",
            403: "Check your API key and access to this Live model.",
            429: "Gemini Live rate limit reached. Try again shortly.",
            503: "Gemini Live is temporarily unavailable. Try again shortly.",
          }[res.statusCode] ||
            "Gemini Live refused the connection (" + res.statusCode + ").",
          { modelAccess: res.statusCode === 403 },
        );
      });
      ws.on("close", (code) =>
        fail(
          code === 1008 || code === 1007
            ? "Check your API key and access to " + this.model + "."
            : "Gemini Live disconnected. Start again to reconnect.",
          { modelAccess: code === 1008 || code === 1007 },
        ),
      );
      ws.on("message", (data) => {
        if (!current()) return;
        let event;
        try {
          event = this.wire.read(JSON.parse(data));
        } catch {
          return fail("Invalid Gemini Live message.");
        }
        if (event.error)
          return fail(
            "Gemini Live request failed. Check model access and quota.",
            { modelAccess: !this.ready },
          );
        if (event.setup) return setup();
        if (event.ready && !this.ready) {
          clearTimeout(this.timeout);
          this.ready = true;
          if (this.reconnectAttempt > 0) this.onReconnect?.();
          this.reconnectAttempt = 0;
          this.stalledSince = null;
          this.finishConnect = null;
          this.screen = new ScreenStream(
            this.frame,
            (data) => {
              if (canSendFrame(this.ws)) this.send(this.wire.image(data));
            },
            (e) => fail(e.message),
            this.fallbackFrame,
          );
          if (this.streaming) this.startVideo();
          resolve();
          return;
        }
        if (this.ready)
          this.receive(event).catch((e) =>
            isPausedError(e.message)
              ? this.recover(e.message)
              : isActionValidationError(e.message)
                ? this.recover()
                : fail(e.message),
          );
      });
    });
  }
  send(message) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(message));
  }
  startVideo() {
    const screen = this.screen;
    screen.continuous = true;
    screen.update().catch(() => {
      // Screen-share hiccup: last valid frame stays, voice/chat live.
      if (screen === this.screen)
        this.status?.("Screen ruk gaya, main sun raha hu…");
    });
  }
  audio(bytes) {
    if (this.closed || !this.ready) return;
    const data = Buffer.from(bytes);
    if (data.length !== this.rate / 25) return;
    if (!this.streaming) {
      this.streaming = true;
      this.startVideo();
    }
    // Slow uplink: skip this audio frame while the buffer is busy.
    // Only a buffer stuck full for the whole stall timeout reconnects.
    if (!canSendFrame(this.ws)) {
      this.stalledSince ??= performance.now();
      if (performance.now() - this.stalledSince > STALL_TIMEOUT_MS)
        return this.fail("Gemini Live upload stalled. Check your connection.");
      return;
    }
    this.stalledSince = null;
    this.send(this.wire.audio(data.toString("base64")));
    // OpenRouter can deliver speech_stopped without a speech_started event.
    // Cancel a running batch locally while the provider detects the new turn.
    if (!this.direct && this.turn) {
      this.loud = isLoud(data) ? this.loud + 1 : 0;
      if (this.loud >= 4) this.barge();
    }
  }
  begin() {
    this.turn?.controller.abort();
    const turn = (this.turn = {
      rounds: 0,
      reply: "",
      controller: new AbortController(),
    });
    this.loud = 0;
    this.arm();
    this.prepare?.();
    this.status("Thinking…");
    this.deadline(turn);
    return turn;
  }
  deadline(turn) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.turn === turn)
        this.fail("Gemini Live timed out. Start again to retry.");
    }, 30000);
  }
  async ask(text) {
    const turn = this.begin();
    turn.preparing = true;
    await this.connect();
    if (this.turn !== turn) return;
    const data = await this.screen.update(this.direct);
    if (this.turn !== turn) return;
    if (!this.screen.previous?.startsWith(jpeg))
      throw Error("Paused · Screen frame not ready yet. Ask again.");
    this.expect(turn, text);
    const hint = this.observe && (await this.observe(this.screen.previous));
    if (this.turn !== turn) return;
    turn.observed = true;
    turn.preparing = false;
    for (const message of this.wire.text(
      hint ? hint + "\n" + text : text,
      data,
    ))
      this.send(message);
  }
  // Only constrain the next tool call. A transcript never triggers input by itself.
  expect(turn, raw) {
    if (turn.rounds || typeof raw !== "string") return;
    const text = raw
      .trim()
      .replace(/[.!?]+$/, "")
      .trim();
    const step = local(text, this.language);
    // Local commands (open chrome, chrome kholo, volume up, close tab)
    // run on the laptop instantly; the cloud model never gets to fake
    // a result like "Chrome has been opened" without a real launch.
    turn.builtin =
      step &&
      (Array.isArray(step) ||
        ["scroll", "open", "offline", "press"].includes(step.action) ||
        /^press space$/i.test(text))
        ? step
        : null;
    turn.target = /^(?:point (?:at|to)|highlight) (?:the )?(.{1,120})$/i.exec(
      text,
    )?.[1];
    if (turn.target && this.screen?.previous) {
      turn.reading = this.findLabel(
        this.screen.previous,
        turn.target,
        turn.controller.signal,
        turn,
      );
    }
  }
  // Transcript fragments refine the target on one frame. Read its words once
  // per turn, so the cache ends with the turn.
  findLabel(frame, text, signal, turn = {}) {
    if (turn.ocr?.frame !== frame)
      turn.ocr = { frame, words: this.readWords(frame, signal) };
    return turn.ocr.words.then(
      (r) => r && matchLabel(r.words, text, r.width, r.height),
    );
  }
  readWords(frame, signal) {
    return readWords(frame, signal);
  }
  async receive(e) {
    if (e.resume) this.handle = e.resume.resumable ? e.resume.newHandle : null;
    if (e.renew) {
      this.renew = true;
      return this.renewIfIdle();
    }
    if (e.cost != null) this.cost?.(e.cost);
    if (e.started) this.speaking = true;
    if (
      e.started ||
      e.interrupted ||
      e.cancelled?.some((id) => this.turn?.pending?.has(id))
    ) {
      this.barge();
      return;
    }
    if (e.spoken && this.streaming) {
      this.speaking = false;
      if (!this.turn) this.begin();
    }
    const turn = this.turn;
    // Never let a frame, a greeting or a late response initiate desktop input.
    if (!turn || turn.preparing) return;
    if (e.transcript && this.streaming) {
      // Google streams input transcription in fragments; OpenRouter sends it whole.
      turn.heard = this.direct
        ? (turn.heard || "") + e.transcript
        : e.transcript;
      this.expect(turn, turn.heard);
    }
    if (e.delta) {
      turn.reply += e.delta;
      this.status(turn.reply);
      // Audio playback can outlast the transcript by more than a second.
      if (!turn.previewed && !turn.rounds && turn.reply.trim()) {
        turn.previewed = true;
        this.preview?.(turn.reply);
      }
      this.deadline(turn);
    }
    if (e.calls?.length) return this.execute(turn, e.calls);
    if (e.done) {
      // Native NON_BLOCKING tools close the originating model turn before
      // generating a follow-up. The router folds the calls into response.done.
      if (turn.toolTurn) {
        turn.toolTurn = false;
        return;
      }
      if (turn.pending) return;
      // Model spoke but never called the tool for a local command:
      // run it for real now and report the verified result instead
      // of whatever the model claimed.
      if (turn.builtin && !turn.rounds) {
        const builtin = turn.builtin;
        turn.builtin = null;
        let message;
        try {
          message =
            (await this.act(validate(asSteps(builtin)), true)) || "Done";
        } catch (err) {
          message = err.message;
        }
        if (this.turn !== turn) return;
        turn.controller.abort();
        this.turn = null;
        clearTimeout(this.timer);
        this.done(message);
        this.renewIfIdle();
        return;
      }
      turn.controller.abort();
      this.turn = null;
      clearTimeout(this.timer);
      this.done(turn.reply.trim() || "Done");
      this.renewIfIdle();
    }
  }
  renewIfIdle() {
    if (!this.renew || this.turn || this.speaking || this.closed) return;
    this.renew = false;
    this.disconnect();
    this.connect().catch((err) => this.fail(err.message));
  }
  async execute(turn, calls) {
    if (calls.every((c) => this.seen.has(c.id))) return;
    const single = !!(turn.builtin || turn.target);
    if (single && turn.pending) return;
    if (turn.pending || turn.rounds + calls.length > 20)
      throw Error("Paused. Ask to continue.");
    const ids = new Set();
    const batches = calls.map((c) => {
      if (
        c.name !== "desktop" ||
        typeof c.id !== "string" ||
        !c.id ||
        ids.has(c.id) ||
        this.seen.has(c.id)
      )
        return [];
      ids.add(c.id);
      // Empty / >8 / partly-invalid model batches are simplified, never
      // thrown: throwing here used to show "Expected 1-8 actions" and
      // stop() killed the microphone.
      return sanitizeSteps(c.args?.steps);
    });
    if (!this.screen.previous)
      throw Error("Waiting for a screen image. Retry your request.");
    if (single) {
      const first = batches[0][0];
      if (turn.builtin) {
        batches[0] = validate(asSteps(turn.builtin));
      } else if (!first || !["label", "box"].includes(first.action)) {
        batches[0] = [];
      } else batches[0] = [first];
    }
    // Live providers can retry an action with a new call ID before the
    // updated screen arrives. Don't apply an identical input twice.
    const repeat =
      batches.flat().some((s) => s.action !== "wait") &&
      isDeepStrictEqual(turn.previous, batches);
    if (repeat && turn.skipped) {
      this.turn = null;
      clearTimeout(this.timer);
      this.done("Paused a repeated action. Ask to continue.");
      this.renewIfIdle();
      return;
    }
    turn.previous = batches;
    turn.skipped = repeat;
    turn.pending = ids;
    turn.toolTurn = this.direct;
    turn.rounds += calls.length;
    for (const id of ids) this.seen.add(id);
    const results = [];
    try {
      // Live audio has no initial text turn. Keep the first lookup local.
      if (!turn.observed && this.observe) {
        await this.observe(this.screen.previous, false);
        if (this.turn !== turn) return;
        turn.observed = true;
      }
      for (const [i, steps] of batches.entries()) {
        const skip = repeat || (i > 0 && single);
        let input = steps;
        if (!skip && turn.target && turn.reading) {
          const point = await turn.reading;
          if (this.turn !== turn) return;
          if (point)
            input = validate([
              { action: "label", text: turn.target, ...point },
            ]);
        }
        let output;
        if (!input.length)
          output =
            "No valid desktop action was given, so nothing ran. " +
            "Reply to the user in words, or call desktop again with " +
            "1-8 simple valid actions. Do not send an empty steps list.";
        else if (skip)
          output =
            "This action already ran. The duplicate was skipped. Stop and wait for a new request.";
        else
          try {
            output = await this.act(input);
          } catch (e) {
            if (!isActionValidationError(e.message)) throw e;
            output =
              "That action could not run (" + e.message + "). Nothing " +
              "changed. Try one simpler valid action, or reply in words.";
          }
        if (this.turn !== turn) return;
        results.push({
          id: calls[i].id,
          name: "desktop",
          response: { output: output || "Executed" },
        });
      }
      // The app already knows when an exact one-step request is complete.
      // Acknowledge it without asking the model to act or narrate again.
      if (single) {
        for (const message of this.wire.results(results, null, true))
          this.send(message);
        this.turn = null;
        turn.controller.abort();
        clearTimeout(this.timer);
        this.done(turn.target ? "Marked · " + turn.target : "Done");
        this.renewIfIdle();
        return;
      }
      this.arm();
      const data = await this.screen.update(this.direct);
      if (this.turn !== turn) return;
      const hint = this.observe && (await this.observe(this.screen.previous));
      if (this.turn !== turn) return;
      if (hint) results.at(-1).response.output += "\n" + hint;
      turn.pending = null;
      this.deadline(turn);
      for (const message of this.wire.results(results, data))
        this.send(message);
    } catch (e) {
      if (this.turn === turn) throw e;
    }
  }
  // A bad model action batch or a paused action ends only this turn.
  // Voice/mic stay alive — no need to press the mic again.
  recover(message = FRIENDLY_ACTION_ERROR) {
    if (this.turn) {
      this.turn.controller.abort();
      this.turn = null;
    }
    clearTimeout(this.timer);
    this.done(message);
    this.renewIfIdle();
  }
  barge() {
    if (!this.turn) return;
    this.turn.controller.abort();
    this.turn = null;
    clearTimeout(this.timer);
    this.cancel();
    this.done("Listening…");
  }
  interrupt() {
    this.turn?.controller.abort();
    this.cancel();
    if (this.turn || this.speaking) {
      this.turn = null;
      this.speaking = false;
      this.handle = null;
      this.disconnect();
      if (this.streaming) this.connect().catch((e) => this.fail(e.message));
    }
  }
  disconnect({ keepDeadline = false } = {}) {
    clearTimeout(this.timeout);
    if (!keepDeadline) clearTimeout(this.timer);
    this.screen?.close();
    this.screen = null;
    this.ready = false;
    this.connection = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.finishConnect?.();
    this.finishConnect = null;
  }
  close() {
    this.turn?.controller.abort();
    this.closed = true;
    this.turn = null;
    this.disconnect();
    this.handle = null;
  }
  tryNextModel() {
    if (this.modelIndex + 1 >= this.models.length) return false;
    this.modelIndex += 1;
    this.model = this.models[this.modelIndex];
    this.wire = (this.direct ? google : router)(
      this.key,
      this.model,
      this.preferences,
    );
    this.rate = this.wire.rate;
    this.status?.("Trying another Gemini Live model…");
    return true;
  }
  // Established voice session dropped/stalled: reconnect up to 4 times
  // with backoff instead of shutting voice down.
  scheduleReconnect() {
    if (this.closed || this.reconnectAttempt >= MAX_RECONNECTS) return false;
    this.reconnectAttempt += 1;
    const attempt = this.reconnectAttempt;
    const delayMs = Math.min(1000 * 2 ** (attempt - 1), 8000);
    this.status?.(`Reconnecting (${attempt}/${MAX_RECONNECTS})…`);
    this.turn?.controller.abort();
    this.turn = null;
    clearTimeout(this.timer);
    this.disconnect();
    const reconnecting = delay(delayMs).then(() =>
      this.closed ? undefined : this.open(),
    );
    this.connection = reconnecting;
    reconnecting.catch((err) => {
      if (this.closed) return;
      if (!this.scheduleReconnect()) {
        this.close();
        this.error(err.message);
      }
    });
    return true;
  }
  fail(message) {
    if (this.closed) return;
    if (isPausedError(message)) return this.recover(message);
    if (isActionValidationError(message)) return this.recover();
    // Screen/frame/socket/503 hiccups reconnect (last frame kept in
    // FrameRing); only real auth/quota errors end the session.
    if (
      (this.streaming || this.ready) &&
      isTransientSessionError(message) &&
      this.scheduleReconnect()
    )
      return;
    this.close();
    this.error(message);
  }
}
module.exports = { Gemini, ScreenStream, canSendFrame, MAX_BUFFER_BYTES, STALL_TIMEOUT_MS, MAX_RECONNECTS };

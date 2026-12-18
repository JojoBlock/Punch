const $ = (id) => document.getElementById(id);
const input = $("prompt");
const defaultPrompt = input.placeholder;
let wording;
let spoken = "";
let hint = defaultPrompt;
function preview(text) {
  spoken = text;
  input.placeholder = spoken || hint;
}
function applyLanguage(settings) {
  const entry = settings.languages.find((l) => l.id === settings.language);
  wording = entry?.status;
  input.lang = $("answer").lang = entry?.id || "";
  hint =
    entry?.examples && entry.id !== "en"
      ? "“" + entry.examples[0] + "”"
      : tr(defaultPrompt);
  preview(spoken);
  refresh();
}
let voice = false,
  busy = false,
  stream,
  context,
  recorder,
  display,
  opening,
  displayVersion = 0,
  version = 0;
const video = document.createElement("video");
video.muted = true;
const panel = document.querySelector("main");
function resizeBar() {
  const style = getComputedStyle(panel);
  const settings = $("settings");
  let height =
    panel.offsetHeight +
    parseFloat(style.marginTop) +
    parseFloat(style.marginBottom);
  if (!settings.hidden) {
    // Ask for the full page even when it is squeezed into the compact window.
    const limit = parseFloat(getComputedStyle(settings).maxHeight);
    height += Math.min(settings.scrollHeight, limit) - settings.offsetHeight;
  }
  // Inline chat gets the wider panel too, like Settings.
  sky.send("resize", height, !settings.hidden || !$("inlineChat").hidden);
}
const barObserver = new ResizeObserver(resizeBar);
barObserver.observe(panel);
// Switching tabs can change the content height without resizing the panel.
for (const child of $("settings").children) barObserver.observe(child);

// The live state already has a dedicated line. Avoid opening an answer
// panel for a second copy of "Listening" on every quiet turn.
let listeningMessage = false;
function syncResponse() {
  $("response").hidden =
    !$("approval").hidden ||
    !$("answer").textContent ||
    (listeningMessage && voice && !$("identity").hidden);
}
function refresh() {
  const text = !!input.value.trim();
  $("go").hidden = !!prefs?.wayland && !text;
  $("go").classList.toggle("text", text);
  $("go").classList.toggle("voice", voice);
  $("go").title = text
    ? tr("Run command")
    : voice
      ? tr("End voice")
      : tr("Start voice");
  $("go").setAttribute("aria-label", $("go").title);
  $("stop").hidden = !busy && !voice;
  $("state").textContent = voice
    ? prefs?.liveModels?.[prefs.provider] || prefs?.provider === "minicpm"
      ? tr("Sharing mic + screen")
      : wording?.listening || tr("Listening")
    : busy
      ? wording?.working || tr("Working")
      : "";
  $("identity").classList.toggle("listening", voice);
  syncResponse();
}
function status(text) {
  const answer = $("answer");
  const { scrollTop, scrollHeight, clientHeight, textContent } = answer;
  const atBottom = scrollHeight - clientHeight - scrollTop <= 1;
  listeningMessage = text === "Listening…" || text === tr("Listening…");
  answer.textContent =
    wording && text === "Listening…"
      ? wording.listening + "…"
      : wording && text === "Done"
        ? wording.done
        : text;
  syncResponse();
  // Keep the reader's place only while the same reply is growing or finishing.
  answer.scrollTop =
    !atBottom && answer.textContent.startsWith(textContent)
      ? scrollTop
      : answer.scrollHeight;
}
function fail(e) {
  status(
    tr(e.message.replace(/^Error invoking remote method '[^']+': Error: /, "")),
  );
}
input.oninput = () => {
  refresh();
  if (!prefs?.wayland && input.value.length === 1 && $("settings").hidden)
    sky.send("warm");
};
$("dismiss").onclick = () => status("");
function release() {
  version++;
  releaseDisplay();
}
function releaseDisplay() {
  displayVersion++;
  if (recorder?.state === "recording") recorder.stop();
  display?.getTracks().forEach((t) => t.stop());
  display = null;
  video.srcObject = null;
  frameCanvas.width = 0;
  opening = null;
}
function reset() {
  release();
  context?.close();
  context = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  voice = busy = false;
  $("approval").hidden = true;
  preview("");
  refresh();
}
async function startVoice(automatic) {
  const v = version;
  const session = await sky.invoke("voice", automatic);
  if (v !== version || !session) return;
  voice = true;
  refresh();
  const mic = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  if (v !== version) {
    mic.getTracks().forEach((t) => t.stop());
    return;
  }
  stream = mic;
  // Mic keep-alive: if the mic track ends by itself (device switch,
  // Windows audio hiccup), reacquire it and keep listening — never
  // turn the whole session off. Only the Stop button stops voice.
  stream.getAudioTracks()[0].onended = () => {
    if (stream === mic && voice) restartVoice();
  };
  context = new AudioContext({ sampleRate: session.rate || 24000 });
  context.onstatechange = () => {
    if (voice && context?.state === "suspended")
      context.resume().catch(() => {});
  };
  await context.audioWorklet.addModule("audio.js");
  if (v !== version) return;
  const processor = new AudioWorkletNode(context, "pcm");
  processor.port.onmessage = (e) => {
    if (voice && v === version) sky.send("audio", e.data);
  };
  context
    .createMediaStreamSource(stream)
    .connect(processor)
    .connect(context.destination);
  await context.resume();
  if (v === version && session.capture) await capture();
}
$("command").onsubmit = async (e) => {
  e.preventDefault();
  if (!$("settings").hidden) return;
  if (input.value.trim()) {
    preview("");
    sky.send("command", input.value);
    input.value = "";
    refresh();
  } else if (prefs?.wayland) return;
  else if (voice) {
    sky.invoke("setAutoListen", false).catch(() => {});
    sky.send("stop");
  }
  else await beginVoice();
};
// Restart voice/mic after a hiccup without user action. Retries with
// backoff; a hard permission denial still surfaces as an error.
let voiceRestartAttempts = 0;
async function restartVoice() {
  if (!voice && voiceRestartAttempts === 0) return;
  reset();
  voice = true; // keep-alive intent: we are coming back, not stopping
  try {
    await startVoice(true);
    voiceRestartAttempts = 0;
  } catch (e) {
    voiceRestartAttempts++;
    if (voiceRestartAttempts <= 5) {
      status(tr("Mic dobara jod raha hu…"));
      setTimeout(restartVoice, Math.min(1500 * voiceRestartAttempts, 6000));
    } else {
      voiceRestartAttempts = 0;
      voice = false;
      sky.send("stop");
      fail(e);
    }
  }
}
async function beginVoice(automatic = false) {
  const requested = version;
  try {
    if (!prefs?.onboarded) {
      await openSettings();
      return;
    }
    await startVoice(automatic);
  } catch (e) {
    // Stop can close the AudioContext while addModule is still loading.
    // A cancelled start must never shut down the next recording.
    if (requested !== version) return;
    sky.send("stop");
    setTimeout(() => fail(e), 60);
  }
}
$("stop").onclick = () => {
  voiceRestartAttempts = 0;
  voice = false;
  sky.invoke("setAutoListen", false).catch(() => {});
  sky.send("stop");
};
document.onkeydown = (e) => {
  if (e.isComposing) return;
  if (e.key === "Escape") {
    if (!$("settings").hidden) $("back").click();
    else if (!$("inlineChat").hidden) $("inlineChatClose").click();
    else sky.send("hide");
  }
};
function capture() {
  if (opening) return opening;
  const v = displayVersion;
  opening = (async () => {
    const s = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 24 },
      audio: false,
    });
    if (v !== displayVersion) {
      s.getTracks().forEach((t) => t.stop());
      throw Error("Cancelled");
    }
    display = s;
    // Screen share hiccup must never kill mic/chat: drop the dead
    // display and recapture; main keeps the last valid frame meanwhile.
    s.getVideoTracks()[0].onended = () => {
      if (s !== display) return;
      releaseDisplay();
      if (voice) capture().catch(() => {});
    };
    video.srcObject = s;
    await video.play();
  })();
  return opening;
}
const frameCanvas = document.createElement("canvas");
// Frame deduplication: on slow internet, never re-upload a screen
// frame that has not changed. A tiny signature (length + start /
// middle / end samples) is compared with the previous background
// frame; an unchanged screen returns "" and the upload is skipped.
// The local last frame always stays fresh, and one keepalive frame
// goes out every 4s so the session frame never expires.
let lastFrameSig = "";
let lastValidFrame = "";
let lastFrameSentAt = 0;
const FRAME_KEEPALIVE_MS = 4000;
function frameSignature(base64) {
  if (!base64) return "";
  const mid = Math.floor(base64.length / 2);
  return `${base64.length}:${base64.slice(0, 64)}:${base64.slice(mid, mid + 64)}:${base64.slice(-64)}`;
}
async function media(kind, arg, fresh = false) {
  if (fresh) {
    // Bind every GNOME recording to a new verified source. Leave the voice
    // session and any newer recording alone on failure or cancellation.
    releaseDisplay();
    const current = displayVersion;
    try {
      return await media(kind, arg);
    } finally {
      if (current === displayVersion) releaseDisplay();
    }
  }
  await capture();
  if (kind === "record") {
    const parts = [];
    const blob = await new Promise((resolve, reject) => {
      recorder = new MediaRecorder(display, { mimeType: "video/webm" });
      const current = recorder;
      current.ondataavailable = (e) => parts.push(e.data);
      current.onerror = () => reject(Error("Recording failed"));
      current.onstop = () => resolve(new Blob(parts));
      current.start();
      setTimeout(() => {
        if (current.state === "recording") current.stop();
      }, arg * 1000);
    });
    return blob.arrayBuffer();
  }
  const { videoWidth: w, videoHeight: h } = video;
  const c = kind === "crop" ? document.createElement("canvas") : frameCanvas;
  const r = kind === "crop" ? arg : { x: 0, y: 0, w: 1000, h: 1000 };
  const scale = kind === "crop" ? 1 : Math.min(1, 1440 / Math.max(w, h));
  const width = Math.max(1, Math.round(((w * r.w) / 1000) * scale));
  const height = Math.max(1, Math.round(((h * r.h) / 1000) * scale));
  if (c.width !== width) c.width = width;
  if (c.height !== height) c.height = height;
  c.getContext("2d").drawImage(
    video,
    (w * r.x) / 1000,
    (h * r.y) / 1000,
    (w * r.w) / 1000,
    (h * r.h) / 1000,
    0,
    0,
    c.width,
    c.height,
  );
  // Low JPEG quality keeps slow Wi-Fi from choking on screen frames.
  if (kind === "crop") return c.toDataURL();
  const frame = c.toDataURL("image/jpeg", 0.45);
  // Local last frame always updates, even when the upload is skipped.
  if (frame) lastValidFrame = frame;
  // Only background (continuous) frames dedupe; a frame asked for
  // directly (tool result, review) always goes through.
  if (arg === "background") {
    const sig = frameSignature(frame);
    if (
      sig === lastFrameSig &&
      Date.now() - lastFrameSentAt < FRAME_KEEPALIVE_MS
    )
      return "";
    lastFrameSig = sig;
  } else {
    lastFrameSig = frameSignature(frame);
  }
  lastFrameSentAt = Date.now();
  return frame || lastValidFrame;
}
if ($("updateReadyBtn"))
  $("updateReadyBtn").onclick = () => sky.invoke("installUpdate");
sky
  .invoke("updateState")
  .then((version) => {
    const btn = $("updateReadyBtn");
    if (btn && version) {
      btn.dataset.ready = version;
      btn.disabled = false;
      btn.textContent = tr("v{version} ready · Restart", { version });
      btn.hidden = false;
    }
  })
  .catch(() => {});
sky.on("ui", async (name, data) => {
  if (name === "updateProgress") {
    $("checkUpdates").disabled = !!data;
    $("updateStatus").textContent = data || tr("Updates from GitHub");
    const btn = $("updateReadyBtn");
    if (btn && !btn.dataset.ready) {
      // Show download progress in the bar itself, not only in Settings.
      btn.hidden = !data;
      btn.disabled = true;
      if (data) btn.textContent = data;
    }
    return;
  }
  switch (name) {
    case "updateReady": {
      const btn = $("updateReadyBtn");
      if (btn && data) {
        btn.dataset.ready = data;
        btn.disabled = false;
        btn.textContent = tr("v{version} ready · Restart", { version: data });
        btn.hidden = false;
      }
      break;
    }
    case "startVoice":
      if (!voice) beginVoice();
      break;
    case "restartVoice":
      restartVoice();
      break;
    case "setup":
      input.value = data;
      refresh();
      if ($("settings").hidden) $("gear").click();
      break;
    case "reconnect":
      if ($("settings").hidden) openSettings(null, true);
      break;
    case "model":
      displayModel(prefs.provider, data);
      break;
    case "focus":
      if ($("inlineChat").hidden) input.focus();
      break;
    case "openInlineChat":
      if ($("inlineChat").hidden) $("chat").click();
      else $("inlineChatInput").focus();
      break;
    case "review":
      $("approval").hidden = !data;
      syncResponse();
      break;
    case "status":
      status(data);
      break;
    case "partial":
      preview(data);
      break;
    case "busy":
      busy = data;
      refresh();
      break;
    case "reset":
      reset();
      break;
    case "release":
      release();
      break;
    case "cancel":
      if (recorder?.state === "recording") recorder.stop();
      break;
    case "media":
      try {
        sky.send(
          "result",
          data.id,
          await media(data.kind, data.arg, data.fresh),
        );
      } catch (e) {
        sky.send("result", data.id, null, e.message);
      }
  }
});
// Online/offline auto-resume: net drops -> tell user, offline commands
// still work; net returns -> resume listening if autoListen was on.
window.addEventListener("offline", () => {
  status(tr("Offline. Local commands still work."));
});
window.addEventListener("online", () => {
  status(tr("Back online."));
  if (prefs?.autoListen && prefs?.onboarded && !voice && !busy)
    beginVoice(true).catch(() => {});
});
input.focus();

// Inline chat: the blue Chat button opens chat inside this same bar,
// like Settings — no separate window.
const inlineHistory = [];
let inlineLoaded = false;
let inlineStreamEl = null;
function addInlineMsg(role, text) {
  const box = $("inlineChatMessages");
  const div = document.createElement("div");
  div.className = "ic-msg " + (role === "user" ? "ic-user" : "ic-punch");
  div.dir = "auto";
  div.textContent = text;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
  return div;
}
$("chat").onclick = async () => {
  const panel = $("inlineChat");
  panel.hidden = !panel.hidden;
  if (!panel.hidden) {
    if (!inlineLoaded) {
      inlineLoaded = true;
      const saved = await sky.invoke("chatHistory").catch(() => []);
      for (const m of saved || []) {
        inlineHistory.push({ role: m.role, content: m.content });
        addInlineMsg(m.role === "assistant" ? "punch" : "user", m.content);
      }
    }
    $("inlineChatInput").focus();
  }
  resizeBar();
};
$("inlineChatClose").onclick = () => {
  $("inlineChat").hidden = true;
  resizeBar();
  input.focus();
};
$("inlineChatClear").onclick = () => {
  inlineHistory.length = 0;
  $("inlineChatMessages").innerHTML = "";
  sky.invoke("clearChatHistory").catch(() => {});
};
sky.on("chat-chunk", (chunk) => {
  if (inlineStreamEl) {
    if (inlineStreamEl.textContent === "…") inlineStreamEl.textContent = "";
    inlineStreamEl.textContent += chunk;
    $("inlineChatMessages").scrollTop = $("inlineChatMessages").scrollHeight;
  }
});
// Voice turns appear in the same timeline as chat.
sky.on("voice-log", (role, text) => {
  if (!text || inlineStreamEl) return;
  inlineHistory.push({ role, content: text });
  if (!$("inlineChat").hidden)
    addInlineMsg(role === "assistant" ? "punch" : "user", text);
});
$("inlineChatForm").onsubmit = async (e) => {
  e.preventDefault();
  const text = $("inlineChatInput").value.trim();
  if (!text || inlineStreamEl) return;
  $("inlineChatInput").value = "";
  addInlineMsg("user", text);
  inlineHistory.push({ role: "user", content: text });
  inlineStreamEl = addInlineMsg("punch", "…");
  try {
    const reply = await sky.invoke("chat", inlineHistory.slice(-30));
    if (inlineStreamEl.textContent === "…" || !inlineStreamEl.textContent)
      inlineStreamEl.textContent = reply || "";
    inlineHistory.push({
      role: "assistant",
      content: inlineStreamEl.textContent || reply || "",
    });
  } catch (err) {
    inlineStreamEl.textContent =
      "Error: " +
      String(err?.message || "Could not reply").replace(
        /^Error invoking remote method '[^']+': Error: /,
        "",
      );
    inlineHistory.pop();
  } finally {
    inlineStreamEl = null;
    $("inlineChatMessages").scrollTop = $("inlineChatMessages").scrollHeight;
  }
};

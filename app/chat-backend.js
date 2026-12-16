// Punch Chat backend: plain conversation using the already-configured
// provider key. No screen, microphone or desktop tools are involved here.
const SYSTEM =
  "You are Punch, a friendly AI assistant. Answer helpfully and clearly. " +
  "Reply in the same language the user writes in. " +
  "You cannot control the computer from chat; if the user wants an action " +
  "on their computer, tell them to type the command directly, " +
  "for example: open calculator.";

const GEMINI_TEXT_FALLBACKS = ["gemini-2.5-flash", "gemini-2.0-flash"];

// Live/voice models (for example
// gemini-2.5-flash-native-audio-preview-12-2025) cannot answer the
// text streamGenerateContent API and return HTTP 400. Map any of them
// to a working text model for chat.
function geminiTextModel(chosen) {
  const model = String(chosen || "").trim();
  if (!model || /live|native-audio|audio|dialog/i.test(model))
    return GEMINI_TEXT_FALLBACKS[0];
  return model;
}

// Pick a text-chat route from whichever key the user already saved.
// Returns null when no usable key exists.
function route(provider, keyFor, models, customBaseUrl) {
  const candidates = [provider, "gemini", "openrouter", "api", "deepseek", "vercel", "custom", "routerlive"];
  for (const id of [...new Set(candidates)]) {
    const key = keyFor(id);
    if (!key) continue;
    if (id === "gemini" || id === "routerlive") {
      const model = geminiTextModel(models?.gemini);
      return { kind: "gemini", key, model, label: "Gemini · " + model };
    }
    if (id === "openrouter")
      return { kind: "openai", key, model: models?.openrouter || "google/gemini-4-neon", url: "https://openrouter.ai/api/v1/chat/completions", label: "OpenRouter" };
    if (id === "api")
      return { kind: "openai", key, model: "gpt-4o-mini", url: "https://api.openai.com/v1/chat/completions", label: "OpenAI" };
    if (id === "deepseek")
      return { kind: "openai", key, model: models?.deepseek || "deepseek-flash", url: "https://api.deepseek.com/chat/completions", label: "DeepSeek" };
    if (id === "vercel")
      return { kind: "openai", key, model: models?.vercel || "google/gemini-4-neon-fast", url: "https://ai-gateway.vercel.sh/v1/chat/completions", label: "Vercel AI Gateway" };
    if (id === "custom" && customBaseUrl)
      return { kind: "openai", key, model: models?.custom || "", url: customBaseUrl.replace(/\/$/, "") + "/chat/completions", label: "Custom API" };
  }
  return null;
}

async function streamLines(response, onData) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line.startsWith("data:")) onData(line.slice(5).trim());
    }
  }
}

async function chat(history, routeInfo, onChunk, request = fetch, extraSystem = "") {
  const systemText = extraSystem ? `${SYSTEM}\n\n${extraSystem}` : SYSTEM;
  if (!routeInfo)
    throw Error(
      "No API key yet. Open Punch Settings, add your Gemini API key, save, then chat here.",
    );
  let full = "";
  const emit = (text) => {
    if (!text) return;
    full += text;
    onChunk?.(text);
  };
  if (routeInfo.kind === "gemini") {
    const body = JSON.stringify({
      systemInstruction: { parts: [{ text: systemText }] },
      contents: history.map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      })),
    });
    // Try the mapped text model first; on a model error (400/404)
    // silently fall back to known working text models.
    const models = [
      ...new Set([geminiTextModel(routeInfo.model), ...GEMINI_TEXT_FALLBACKS]),
    ];
    let lastStatus = 0;
    for (const model of models) {
      const url =
        "https://generativelanguage.googleapis.com/v1beta/models/" +
        encodeURIComponent(model) +
        ":streamGenerateContent?alt=sse";
      const response = await request(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": routeInfo.key },
        body,
      });
      if (!response.ok) {
        lastStatus = response.status;
        if (response.status === 400 || response.status === 404) continue;
        throw Error("Gemini chat failed (" + response.status + "). Check your API key in Settings.");
      }
      await streamLines(response, (data) => {
        try {
          const json = JSON.parse(data);
          for (const part of json.candidates?.[0]?.content?.parts || [])
            emit(part.text);
        } catch {}
      });
      break;
    }
    if (!full.trim() && lastStatus)
      throw Error("Gemini chat failed (" + lastStatus + "). Check your API key in Settings.");
  } else {
    const response = await request(routeInfo.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + routeInfo.key,
      },
      body: JSON.stringify({
        model: routeInfo.model,
        stream: true,
        messages: [{ role: "system", content: systemText }, ...history],
      }),
    });
    if (!response.ok)
      throw Error("Chat failed (" + response.status + "). Check your API key in Settings.");
    await streamLines(response, (data) => {
      if (data === "[DONE]") return;
      try {
        emit(JSON.parse(data).choices?.[0]?.delta?.content);
      } catch {}
    });
  }
  if (!full.trim()) throw Error("Punch got an empty reply. Please try again.");
  return full;
}

module.exports = { chat, route, SYSTEM, geminiTextModel, GEMINI_TEXT_FALLBACKS };

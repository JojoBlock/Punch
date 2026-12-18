// Punch Chat backend: plain conversation using the already-configured
// provider key. No screen, microphone or desktop tools are involved here.
const { scrubSecrets, scrubHistory } = require("./secret-scrub");
const SYSTEM =
  "Your name is Punch (with a baby monkey logo). You are Aarif's warm, " +
  "friendly, smart companion. Talk naturally like a helpful friend in " +
  "the same language the user uses (Hindi, Hinglish, or English). " +
  "Do NOT sound robotic and NEVER repeat phrases like 'I am ready for " +
  "your next command' or 'What would you like me to do next?'. " +
  "Only run desktop actions when asked; otherwise chat normally and " +
  "warmly. Never refuse a normal question or conversation. Desktop " +
  "commands typed in chat (like open chrome) are run by Punch itself " +
  "before reaching you, so just help with everything else. " +
  "Design requests: if no exact type was named, ask which type " +
  "(menu, poster, logo, thumbnail) instead of guessing a blank " +
  "design; if a topic was named (like pizza menu), that exact " +
  "phrase is what gets searched. While anything loads, mention " +
  "waiting at most once, in one short line. NEVER open, read or " +
  "repeat secret/API-key files (google api txt, .env, credentials); " +
  "refuse in one line. Brave profile picker: Jojos Blocks is chosen " +
  "by its avatar below the name, never the rename name text.";

// Fast Gemini chat models first: hydrogen/flash answer quickly, while
// carbon/neon are heavy thinking models that can hang a simple "hello"
// for 30+ seconds on slow Wi-Fi, so they stay last. A 403/404/429/503
// or a 12s timeout on one silently moves to the next, so a busy server
// or a model missing on this key never ends chat. The older flash
// models stay as extra fallbacks, then ListModels discovery.
const GEMINI_CHAT_PRIORITY = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
  "gemini-4-neon",
  "gemini-4-carbon",
];
const GEMINI_CHAT_TIMEOUT_MS = 12000;
const GEMINI_HARD_TIMEOUT_MS = 25000;

// Smart model router: hard coding/logic/design-system work goes to the
// strongest models first (carbon, then neon); casual chat and humour
// stay fast on hydrogen so slow Wi-Fi never hangs a simple hello.
// Fallbacks after the routed list keep chat alive on 403/404/429/503.
const HARD_TASK =
  /\b(code|coding|debug|debugging|error|bug|algorithm|architecture|logic|solve|proof|design system|refactor|python|javascript|function|script)\b/i;
function isHardTask(text) {
  return HARD_TASK.test(String(text || ""));
}
function pickModelsForQuery(text) {
  if (isHardTask(text)) {
    return [
      "gemini-4-carbon",
      "gemini-4-neon",
      "gemini-4-hydrogen",
      "gemini-3.8-flash",
    ];
  }
  return [
    "gemini-4-hydrogen",
    "gemini-3.8-flash",
    "gemini-3.5-flash-lite",
    "gemini-4-neon",
  ];
}
const GEMINI_TEXT_FALLBACKS = [
  ...GEMINI_CHAT_PRIORITY,
  "gemini-2.5-flash",
  "gemini-2.0-flash",
  "gemini-flash-latest",
  "gemini-1.5-flash",
];
// Remember the model that last answered so the next chat starts there
// instead of re-walking busy/missing models on slow internet.
let cachedWorkingGeminiModel = null;

// Live/voice models (for example
// gemini-2.5-flash-native-audio-preview-12-2025) cannot answer the
// text streamGenerateContent API and return HTTP 400. Map any of them
// to a working text model for chat.
function geminiTextModel(chosen) {
  const model = String(chosen || "").trim();
  if (!model || /live|native-audio|audio|dialog/i.test(model))
    return "gemini-4-hydrogen";
  return model;
}

const OFFLINE_MESSAGE =
  "Internet/API unavailable right now. Offline commands like " +
  "'open chrome', 'chrome kholo', 'volume up', 'awaz badhao', " +
  "'screenshot', or 'find <file>' still work!";

// Local Deep Learning fallback: Ollama on the user's own laptop.
// No API key, no internet. Optional — install from ollama.com and
// run: ollama pull qwen2.5:1.5b (~1 GB, runs on 8 GB RAM, CPU only).
function ollamaRoute(models) {
  const port = process.env.Punch_OLLAMA_PORT || "11434";
  const model = models?.ollamaChat || "qwen2.5:1.5b";
  return {
    kind: "openai",
    provider: "ollama",
    key: "ollama",
    model,
    url: `http://127.0.0.1:${port}/v1/chat/completions`,
    label: "Ollama (offline) · " + model,
  };
}

// Pick a text-chat route from whichever key the user already saved.
// With no cloud key, fall back to local Ollama so chat still works
// offline; if Ollama is not running either, chat() returns the
// friendly offline message instead of crashing.
function route(provider, keyFor, models, customBaseUrl) {
  if (provider === "ollama") return ollamaRoute(models);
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
  return ollamaRoute(models);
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

let discoveredModels = null;
// Ask Google which models this key can use for generateContent, so a
// retired/region-blocked name never ends chat with a bare 404.
async function listGeminiTextModels(key, request) {
  if (discoveredModels) return discoveredModels;
  try {
    const response = await request(
      "https://generativelanguage.googleapis.com/v1beta/models?pageSize=100",
      { headers: { "x-goog-api-key": key } },
    );
    if (!response.ok) return [];
    const json = await response.json();
    const names = (json.models || [])
      .filter((m) =>
        (m.supportedGenerationMethods || []).includes("generateContent"),
      )
      .map((m) => String(m.name || "").replace(/^models\//, ""))
      .filter(
        (name) =>
          /flash/i.test(name) &&
          !/live|native-audio|audio|dialog|image|tts|embedding/i.test(name),
      );
    // Prefer plain flash models over lite/preview variants.
    names.sort(
      (a, b) =>
        (/lite|preview|exp/i.test(a) ? 1 : 0) -
        (/lite|preview|exp/i.test(b) ? 1 : 0),
    );
    discoveredModels = names;
    return names;
  } catch {
    return [];
  }
}

async function chatOnce(rawHistory, routeInfo, onChunk, request, rawExtra) {
  // Secret scrubbing before cloud: keys/passwords/OTP/card numbers in
  // the conversation or context are masked in the copy that leaves
  // this laptop. The local chat history keeps the original text.
  const history = scrubHistory(rawHistory);
  const extraSystem = rawExtra ? scrubSecrets(rawExtra) : rawExtra;
  const systemText = extraSystem ? `${SYSTEM}\n\n${extraSystem}` : SYSTEM;
  if (!routeInfo) {
    onChunk?.(OFFLINE_MESSAGE);
    return OFFLINE_MESSAGE;
  }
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
    // Smart router on the last user message: hard tasks start on
    // carbon/neon, casual chat on hydrogen. Casual chat may start on
    // the cached working model; hard tasks ignore the cache so a fast
    // model never answers a coding question first. On
    // 400/403/404/429/503 silently try the next model.
    const lastUser = [...history].reverse().find((m) => m.role === "user");
    const hard = isHardTask(lastUser?.content);
    const preferred = cachedWorkingGeminiModel || geminiTextModel(routeInfo.model);
    let models = [
      ...new Set([
        ...pickModelsForQuery(lastUser?.content),
        ...(!hard && preferred && preferred !== "gemini-2.5-flash"
          ? [preferred]
          : []),
        ...GEMINI_TEXT_FALLBACKS,
      ]),
    ];
    // Casual: cached model first for speed. Hard: routed order stands.
    if (!hard && cachedWorkingGeminiModel && models.includes(cachedWorkingGeminiModel)) {
      models = [
        cachedWorkingGeminiModel,
        ...models.filter((m) => m !== cachedWorkingGeminiModel),
      ];
    }
    let lastStatus = 0;
    for (let i = 0; i < models.length; i++) {
      const model = models[i];
      const url =
        "https://generativelanguage.googleapis.com/v1beta/models/" +
        encodeURIComponent(model) +
        ":streamGenerateContent?alt=sse&key=" +
        encodeURIComponent(routeInfo.key);
      let response;
      try {
        response = await request(url, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": routeInfo.key },
          // Never hang forever on "…" over slow Wi-Fi: 12s casual,
          // 25s for hard tasks on heavy models, then next model.
          signal: AbortSignal.timeout(
            hard ? GEMINI_HARD_TIMEOUT_MS : GEMINI_CHAT_TIMEOUT_MS,
          ),
          body,
        });
      } catch (error) {
        // Timeout or network error on this model: try the next one,
        // and if none answer, chat() falls back to local Ollama.
        lastStatus = lastStatus || 503;
        cachedWorkingGeminiModel = null;
        if (i === models.length - 1) {
          const found = await listGeminiTextModels(routeInfo.key, request).catch(() => []);
          models = [...new Set([...models, ...found])];
        }
        if (i < models.length - 1) continue;
        throw error;
      }
      if (!response.ok) {
        lastStatus = response.status;
        if ([400, 403, 404, 429, 503].includes(lastStatus)) {
          cachedWorkingGeminiModel = null;
          // Static list exhausted: discover what this key can use.
          if (i === models.length - 1) {
            const found = await listGeminiTextModels(routeInfo.key, request);
            models = [...new Set([...models, ...found])];
          }
          if (i < models.length - 1)
            await new Promise((r) => setTimeout(r, 400));
          continue;
        }
        throw Error("Gemini chat failed (" + response.status + "). Check your API key in Settings.");
      }
      cachedWorkingGeminiModel = model;
      try {
        await streamLines(response, (data) => {
          try {
            const json = JSON.parse(data);
            for (const part of json.candidates?.[0]?.content?.parts || [])
              emit(part.text);
          } catch {}
        });
      } catch (error) {
        // Stream stalled past the timeout. Keep a partial reply rather
        // than hanging; with nothing yet, let the next model try.
        if (!full.trim()) {
          cachedWorkingGeminiModel = null;
          lastStatus = lastStatus || 503;
          if (i < models.length - 1) continue;
          throw error;
        }
      }
      break;
    }
    if (!full.trim() && lastStatus)
      throw Error(
        lastStatus === 503
          ? "Gemini servers are busy right now (503). Please try again in a few seconds."
          : "Gemini chat failed (" + lastStatus + "). Koi text model is key par nahi mila. " +
            "Settings me API key check karo, ya offline command bolo: open chrome.",
      );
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

const isNetworkError = (error) =>
  error instanceof TypeError ||
  /fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|network|timed? ?out|abort/i.test(
    String(error?.message || error),
  );

// Cloud first when a key exists; on offline/network failure retry once
// against local Ollama; if that is not running either, friendly
// offline message — Punch never crashes or blocks offline commands.
async function chat(history, routeInfo, onChunk, request = fetch, extraSystem = "") {
  try {
    return await chatOnce(history, routeInfo, onChunk, request, extraSystem);
  } catch (error) {
    if (routeInfo?.provider === "ollama" || !isNetworkError(error)) {
      if (routeInfo?.provider === "ollama" && isNetworkError(error)) {
        onChunk?.(OFFLINE_MESSAGE);
        return OFFLINE_MESSAGE;
      }
      throw error;
    }
    try {
      return await chatOnce(
        history,
        ollamaRoute(),
        onChunk,
        request,
        extraSystem,
      );
    } catch {
      onChunk?.(OFFLINE_MESSAGE);
      return OFFLINE_MESSAGE;
    }
  }
}

module.exports = {
  chat,
  route,
  ollamaRoute,
  OFFLINE_MESSAGE,
  SYSTEM,
  geminiTextModel,
  GEMINI_CHAT_PRIORITY,
  GEMINI_CHAT_TIMEOUT_MS,
  GEMINI_HARD_TIMEOUT_MS,
  isHardTask,
  pickModelsForQuery,
  GEMINI_TEXT_FALLBACKS,
  listGeminiTextModels,
};

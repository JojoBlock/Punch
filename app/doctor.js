// One-click self-diagnostic for Settings (Freefall "doctor" style).
// Plain-language checks only. API key values are never printed,
// logged, or returned — only whether one is saved and works.
const fs = require("node:fs");
const path = require("node:path");

async function pingLocal(url, timeoutMs = 1500, fetchFn = fetch) {
  try {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
    return !!res.ok;
  } catch {
    return false;
  }
}
async function pingGeminiModel(apiKey, model, fetchFn = fetch) {
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetchFn(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(7000),
      body: JSON.stringify({
        contents: [{ parts: [{ text: "ok" }] }],
        generationConfig: { maxOutputTokens: 5 },
      }),
    });
    return { model, ok: !!res.ok, status: res.status };
  } catch {
    return { model, ok: false, status: 0 };
  }
}
function chromePaths(platform = process.platform, env = process.env) {
  if (platform === "win32")
    return [
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      path.join(env.LOCALAPPDATA || "", "Google\\Chrome\\Application\\chrome.exe"),
    ];
  if (platform === "darwin")
    return ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];
  return ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"];
}
async function runDoctor({
  apiKey = "",
  platform = process.platform,
  fetchFn = fetch,
  existsSync = fs.existsSync,
  models = ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.5-flash-lite"],
} = {}) {
  const checks = [];
  const chromeFound = chromePaths(platform).find((p) => p && existsSync(p));
  checks.push({
    name: "Chrome",
    ok: !!chromeFound,
    detail: chromeFound ? "Found" : "Not found in default paths",
  });
  checks.push({
    name: "API key",
    ok: !!apiKey,
    detail: apiKey ? "Saved (hidden for safety)" : "Missing — add in Settings",
  });
  if (apiKey) {
    let working = null;
    for (const model of models) {
      const r = await pingGeminiModel(apiKey, model, fetchFn);
      if (r.ok) {
        working = r;
        break;
      }
      working = r;
    }
    checks.push({
      name: "Gemini model",
      ok: !!working?.ok,
      detail: working?.ok
        ? `Working: ${working.model}`
        : `Unavailable (HTTP ${working?.status || "timeout"})`,
    });
  }
  checks.push({
    name: "Local Ollama (11434)",
    ok: await pingLocal("http://127.0.0.1:11434/api/tags", 1500, fetchFn),
    detail: "Optional offline chat",
  });
  checks.push({
    name: "Local Whisper STT (8178)",
    ok: await pingLocal("http://127.0.0.1:8178/health", 1500, fetchFn),
    detail: "Optional offline voice",
  });
  return checks;
}
module.exports = { runDoctor, pingLocal, pingGeminiModel, chromePaths };

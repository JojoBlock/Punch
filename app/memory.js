// Punch memory: persistent chat history + remembered user details.
// Offline-first, local files only. Secrets are never saved.
const fs = require("node:fs");
const path = require("node:path");

const MAX_NOTES = 30;
const MAX_CHAT = 100;

const SECRET_RE =
  /(?:AIza[0-9A-Za-z_-]{10,}|sk-[0-9A-Za-z_-]{10,}|vck_[0-9A-Za-z_-]{10,}|Bearer\s+\S+|\b(?:api[_\s-]?key|password|passcode|pin|otp|secret|token|cvv)\b\s*[:=is]?\s*\S+)/i;

function isSensitive(text) {
  return !text || SECRET_RE.test(text);
}

function readJson(file, fallback) {
  try {
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    }
  } catch {}
  return fallback;
}

function writeJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2), { mode: 0o600 });
}

function extractFacts(text) {
  const clean = String(text || "").trim();
  if (!clean || clean.length > 500 || isSensitive(clean)) return [];

  const facts = [];
  const patterns = [
    /(?:my name is|i am|i'm|mera naam|main)\s+([A-Za-z][A-Za-z0-9 ._-]{1,35})/i,
    /(?:remember(?:\s+that)?|yaad rakhna(?:\s+ki)?|save this\s*[:\-]?)\s+(.{4,160})/i,
    /(?:my\s+(?:downloads|desktop|documents|projects?|chrome|browser|work)\s+(?:folder|path|app)\s+(?:is|at))\s+(.{3,160})/i,
    /([A-Za-z]:\\[^\n"<>|*?]{3,140})/,
    /(?:always\s+(?:reply|use|open|speak)|hamesha\s+)(.{4,120})/i,
  ];

  for (const re of patterns) {
    const m = clean.match(re);
    if (m && m[0] && !isSensitive(m[0])) {
      facts.push(m[0].replace(/\s+/g, " ").trim());
    }
  }
  return [...new Set(facts)];
}

function createMemoryStore(userDataDir) {
  const memoryFile = path.join(userDataDir, "memory.json");
  const chatFile = path.join(userDataDir, "chat-history.json");

  let memory = readJson(memoryFile, { notes: [] });
  if (!Array.isArray(memory.notes)) memory = { notes: [] };

  let chatHistory = readJson(chatFile, []);
  if (!Array.isArray(chatHistory)) chatHistory = [];

  function learnFromText(text) {
    const found = extractFacts(text);
    if (!found.length) return false;
    let changed = false;
    for (const fact of found) {
      const exists = memory.notes.some(
        (n) => n.toLowerCase() === fact.toLowerCase(),
      );
      if (!exists) {
        memory.notes.push(fact);
        changed = true;
      }
    }
    if (changed) {
      if (memory.notes.length > MAX_NOTES) {
        memory.notes = memory.notes.slice(-MAX_NOTES);
      }
      writeJson(memoryFile, memory);
    }
    return changed;
  }

  function getNotes() {
    return [...memory.notes];
  }

  function clearMemory() {
    memory = { notes: [] };
    writeJson(memoryFile, memory);
  }

  function getChatHistory() {
    return [...chatHistory];
  }

  function saveChatHistory(messages) {
    chatHistory = (Array.isArray(messages) ? messages : [])
      .filter(
        (m) =>
          m &&
          (m.role === "user" || m.role === "assistant") &&
          typeof m.content === "string" &&
          !isSensitive(m.content),
      )
      .slice(-MAX_CHAT);
    writeJson(chatFile, chatHistory);
  }

  function clearChatHistory() {
    chatHistory = [];
    writeJson(chatFile, chatHistory);
  }

  function formatPromptContext({
    config,
    provider,
    model,
    includeRecentChat = false,
  } = {}) {
    const lines = [];
    if (provider || model) {
      lines.push(
        `Active setup: provider=${provider || "unknown"}, model=${model || "default"}.`,
      );
    }
    if (config?.preferences?.trim() && !isSensitive(config.preferences)) {
      lines.push(`User instructions: ${config.preferences.trim()}`);
    }
    if (memory.notes.length) {
      lines.push(
        "Remembered user details:\n- " + memory.notes.join("\n- "),
      );
    }
    if (includeRecentChat && chatHistory.length) {
      const recent = chatHistory
        .slice(-6)
        .map(
          (m) =>
            `${m.role === "user" ? "User" : "Punch"}: ${m.content.slice(0, 220)}`,
        )
        .join("\n");
      lines.push("Recent chat context:\n" + recent);
    }
    return lines.join("\n\n");
  }

  return {
    learnFromText,
    getNotes,
    clearMemory,
    getChatHistory,
    saveChatHistory,
    clearChatHistory,
    formatPromptContext,
  };
}

module.exports = { createMemoryStore, isSensitive };

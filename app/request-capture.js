// Twring-style request capture: every request Punch receives is written
// to a local file (userData/requests.jsonl) so nothing is lost if the
// chat closes, the app restarts, or a call drops mid-sentence. Secrets
// are scrubbed before writing; the file never leaves this laptop and
// no external signup/account is involved.
const fs = require("node:fs");
const path = require("node:path");
const { scrubSecrets } = require("./secret-scrub");

const MAX_BYTES = 512 * 1024; // rotate by keeping the newest half

function createRequestCapture(dir, now = () => Date.now()) {
  const file = path.join(dir, "requests.jsonl");
  const capture = (entry = {}) => {
    try {
      const row = {
        at: new Date(now()).toISOString(),
        source: String(entry.source || "chat").slice(0, 24),
        kind: String(entry.kind || "request").slice(0, 24),
        text: scrubSecrets(String(entry.text || "")).slice(0, 1000),
        ...(entry.outcome
          ? { outcome: String(entry.outcome).slice(0, 60) }
          : {}),
      };
      if (!row.text && !entry.outcome) return null;
      fs.appendFileSync(file, JSON.stringify(row) + "\n", { mode: 0o600 });
      try {
        if (fs.statSync(file).size > MAX_BYTES) {
          const lines = fs.readFileSync(file, "utf8").trim().split("\n");
          fs.writeFileSync(file, lines.slice(-Math.ceil(lines.length / 2)).join("\n") + "\n", { mode: 0o600 });
        }
      } catch {}
      return row;
    } catch {
      return null; // capture must never break the actual request
    }
  };
  const recent = (limit = 10) => {
    try {
      return fs
        .readFileSync(file, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .slice(-limit)
        .map((line) => {
          try { return JSON.parse(line); } catch { return null; }
        })
        .filter(Boolean);
    } catch {
      return [];
    }
  };
  return { capture, recent, file };
}

module.exports = { createRequestCapture };

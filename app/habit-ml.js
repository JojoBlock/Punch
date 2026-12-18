// Offline-first layer (Problem 7): lightweight on-device "ML" —
// Hinglish intent matching by token similarity plus a habit tracker.
// No internet, no API key, <1 MB. Cloud Generative AI stays only for
// hard questions; these commands always work offline.
const fs = require("node:fs");
const path = require("node:path");

// Hindi + English (Hinglish) intent examples for similarity matching.
const INTENTS = [
  {
    cmd: "open chrome",
    phrases: ["chrome kholo", "google chrome open", "browser kholo", "open browser"],
  },
  {
    cmd: "open notepad",
    phrases: ["notepad kholo", "open notes", "likhne ke liye kholo"],
  },
  {
    cmd: "open calculator",
    phrases: ["calculator kholo", "hisab kholo", "calc open"],
  },
  {
    cmd: "open downloads",
    phrases: ["downloads kholo", "downloads folder", "download dikhao"],
  },
  {
    cmd: "volume up",
    phrases: ["awaz badhao", "volume tez karo", "sound badhao", "increase volume"],
  },
  {
    cmd: "volume down",
    phrases: ["awaz kam karo", "volume dheere karo", "decrease volume", "sound kam"],
  },
  {
    cmd: "mute",
    phrases: ["awaz band karo", "mute karo", "volume mute", "chup karo"],
  },
  {
    cmd: "screenshot",
    phrases: ["screenshot lo", "screen capture", "photo lo screen ki", "take screenshot"],
  },
  {
    cmd: "copy",
    phrases: ["copy karo", "ye copy", "copy this"],
  },
  {
    cmd: "paste",
    phrases: ["paste karo", "yahan paste", "paste this"],
  },
  {
    cmd: "scroll down",
    phrases: ["niche scroll karo", "neeche jao", "page niche karo"],
  },
  {
    cmd: "scroll up",
    phrases: ["upar scroll karo", "oopar jao", "page upar karo"],
  },
];

function tokens(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function jaccard(a, b) {
  const sa = new Set(a);
  const sb = new Set(b);
  if (!sa.size || !sb.size) return 0;
  let common = 0;
  for (const w of sa) if (sb.has(w)) common++;
  return common / (sa.size + sb.size - common);
}

// Pure Hinglish -> English command mapping. `aliases` are the user's
// learned custom phrases (from habits.json). Returns null when unsure,
// so the caller can fall through to the cloud model instead of guessing.
function matchHinglish(input, aliases = {}) {
  const clean = String(input || "")
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, "")
    .replace(/\s+/g, " ");
  if (!clean) return null;

  // 1. Learned custom user aliases first.
  if (aliases[clean]) return aliases[clean];

  // 2. Dynamic Hinglish patterns ("<app> kholo", "<app> band karo", ...).
  // "awaz band karo" is mute, not "close awaz" — exact intents win below
  // only if we check them first for these known phrases.
  const exact = INTENTS.find((item) =>
    item.phrases.some((phrase) => phrase === clean),
  );
  if (exact) return exact.cmd;

  const openMatch = clean.match(/^([a-z0-9 ._-]+?)\s+(?:kholo|chalao|open karo)$/);
  if (openMatch) return `open ${openMatch[1].trim()}`;

  const closeMatch = clean.match(/^([a-z0-9 ._-]+?)\s+(?:band karo|close karo)$/);
  if (closeMatch) return `close ${closeMatch[1].trim()}`;

  const findMatch = clean.match(/^(.+?)\s+(?:dhundho|khojo|find karo)$/);
  if (findMatch) return `find ${findMatch[1].trim()}`;

  const searchMatch =
    clean.match(/^(.+?)\s+(?:search|google)\s+(?:kro|karo|kar do|karna)$/) ||
    clean.match(/^(?:search|google)\s+(?:kro|karo|kar do|karna)\s+(.+)$/);
  if (searchMatch) return `search ${searchMatch[1].trim()}`;

  // 3. Similarity match against known Hinglish/English phrases.
  const inTokens = tokens(clean);
  let bestCmd = null;
  let bestScore = 0;
  for (const item of INTENTS) {
    for (const phrase of item.phrases) {
      const score = jaccard(inTokens, tokens(phrase));
      if (score > bestScore) {
        bestScore = score;
        bestCmd = item.cmd;
      }
    }
  }
  return bestScore >= 0.5 ? bestCmd : null;
}

function createHabitML(userDataDir) {
  const file = path.join(userDataDir, "habits.json");
  let data = { counts: {}, aliases: {} };
  try {
    if (fs.existsSync(file)) {
      data = { ...data, ...JSON.parse(fs.readFileSync(file, "utf8")) };
    }
  } catch {}

  function save() {
    try {
      const tmp = file + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, file);
    } catch {}
  }

  function record(command) {
    const key = String(command || "").trim().toLowerCase();
    if (!key || key.length > 80) return;
    data.counts[key] = (data.counts[key] || 0) + 1;
    save();
  }

  function learnAlias(phrase, targetCommand) {
    const p = String(phrase || "").trim().toLowerCase();
    const t = String(targetCommand || "").trim();
    if (!p || !t) return false;
    data.aliases[p] = t;
    save();
    return true;
  }

  function topHabits(limit = 5) {
    return Object.entries(data.counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([cmd, count]) => ({ cmd, count }));
  }

  return {
    record,
    learnAlias,
    topHabits,
    matchHinglish: (input) => matchHinglish(input, data.aliases),
  };
}

module.exports = { createHabitML, matchHinglish, INTENTS };

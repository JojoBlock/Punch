// Video-test guards (18 Dec 2026 live test):
// 1. Punch opened a "google api" text file holding a key. Secret
//    files are never opened, read, clicked into, typed into or
//    copied — deterministic block, not just a prompt rule.
// 2. Brave profile picker: Punch clicked the "Jojos Blocks" name
//    text, which opens rename editing, instead of the avatar.
//    Profile choice must click the avatar/card body below the name,
//    never the name text, rename field or the ⋮ menu.
// 3. "Connecting to Gemini Live…" hung with no feedback. Connecting
//    now reports progress and times out cleanly; chat stays alive.
// 4. A search asked before/without a profile must run after the
//    profile opens, in that same browser.

const SECRET_FILE_RE =
  /(?:\bgoogle\s*api\b|\bapi[\s_-]*key\b|\bsecret\b|\bcredentials?\b|\bpasswords?\b|\bpasscode\b|\bprivate[\s_-]*key\b|\baccess[\s_-]*token\b|\bauth[\s_-]*token\b|(?:^|[\s\\/])\.env(?:\b|\.)|\.(?:pem|key|p12|pfx|kdbx)\b|\bid_rsa\b|\bseed[\s_-]*phrase\b)/i;

function isSecretFileRef(text) {
  return SECRET_FILE_RE.test(String(text || ""));
}

const SECRET_REFUSAL =
  "Ye secret/API key wali file hai Aarif, main ise nahi kholunga aur na padhunga. Key sirf Settings me daaliye, file band karke rakhiye.";

// True when a step batch must not run at all. Closing a secret file
// that is already open stays allowed; everything that could reveal
// its contents (open/find/click/type/copy/screenshot region) is not.
function secretStepBlock(steps, windowTitle = "") {
  const list = Array.isArray(steps) ? steps : [];
  const titleSecret = isSecretFileRef(windowTitle);
  for (const step of list) {
    if (!step) continue;
    const text = String(step.text || "");
    const closing =
      (step.action === "offline" && /^close\b/i.test(text)) ||
      (step.action === "press" && /^(?:alt\+f4|primary\+w)$/i.test(text.trim()));
    if (closing) continue;
    if (
      ["open", "offline", "type", "label"].includes(step.action) &&
      isSecretFileRef(text)
    )
      return true;
    if (
      titleSecret &&
      ["click", "double_click", "right_click", "type", "copy_region", "record"].includes(
        step.action,
      )
    )
      return true;
  }
  return false;
}

// ---- Browser profile picker -------------------------------------
const PROFILE_NAME_RE = /\bjojos?\s*blocks?\b/i;
function isProfilePickerTitle(title) {
  return /who'?s using (?:brave|chrome)|choose (?:a )?profile|select (?:a )?profile/i.test(
    String(title || ""),
  );
}

// "brave kholo jojos blocks profile me live news search karo"
// -> { browser:"brave", profile:"Jojos Blocks", query:"live news" }
function profileIntent(command) {
  const text = String(command || "").trim();
  const lower = text.toLowerCase();
  if (!/\bprofile\b/.test(lower) && !PROFILE_NAME_RE.test(text))
    return { action: "none" };
  if (!/\b(brave|chrome|profile|kholo|open|search)\b/.test(lower))
    return { action: "none" };
  const browser = /\bchrome\b/.test(lower) ? "chrome" : "brave";
  const profile = PROFILE_NAME_RE.test(text) ? "Jojos Blocks" : "";
  let query = "";
  const search = lower.match(
    /(?:search\s+(?:kro|karo|kar do)\s+|search\s+)(.+?)[.!?]*$/,
  );
  const trailing = lower.match(/^(.+?)\s+(?:search|google)\s+(?:kro|karo|kar do)[.!?]*$/);
  if (search && !/\bprofile\b/.test(search[1])) query = search[1].trim();
  else if (trailing && !/\b(profile|brave|chrome)\b/.test(trailing[1]))
    query = trailing[1].trim();
  query = query.replace(/^(?:kro|karo|kar do)\s+/, "").trim();
  return { action: "profile", browser, profile, query };
}

// UI map lines: "Type|Name|cx,cy" or "Type|Name|cx,cy|wxh".
function parseUiMap(map) {
  return String(map || "")
    .split(/\r?\n/)
    .map((line) => {
      const m = /^([^|]+)\|([^|]+)\|(-?\d+),(-?\d+)(?:\|(\d+)x(\d+))?$/.exec(
        line.trim(),
      );
      if (!m) return null;
      return {
        type: m[1],
        name: m[2].trim(),
        x: Number(m[3]),
        y: Number(m[4]),
        w: Number(m[5] || 0),
        h: Number(m[6] || 0),
      };
    })
    .filter(Boolean);
}

const norm = (s) =>
  String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Pixel point on the profile AVATAR (below the name text), or null.
// The name label / rename Edit / ⋮ menu are never the target: when
// only the name element is known, click well below its center,
// where the round avatar sits on the Brave/Chrome picker card.
function profileAvatarPoint(map, profile = "Jojos Blocks") {
  const items = parseUiMap(map);
  const want = norm(profile);
  const named = items.filter((i) => norm(i.name) === want);
  if (!named.length) return null;
  // A rename Edit with the profile name means a previous click hit
  // the name text: caller must Escape first, then click avatar.
  const renaming = named.some((i) => i.type === "Edit");
  const card =
    named.find((i) => ["Button", "ListItem"].includes(i.type) && i.h >= 80) ||
    named.find((i) => i.type !== "Edit") ||
    named[0];
  const below = card.h >= 80 ? Math.round(card.h * 0.18) : 56;
  return { x: card.x, y: card.y + below, renaming };
}

// Search queued while the profile picker is up; runs once the
// chosen profile window is actually in front.
class ProfileSearchQueue {
  constructor({ maxAgeMs = 2 * 60 * 1000 } = {}) {
    this.maxAgeMs = maxAgeMs;
    this.pending = null;
  }
  arm(query, browser = "brave", now = Date.now()) {
    const q = String(query || "").trim();
    if (!q) return false;
    this.pending = { query: q, browser, at: now };
    return true;
  }
  // Returns the queued search when the picker is gone, else null.
  ready(windowTitle, now = Date.now()) {
    if (!this.pending) return null;
    if (now - this.pending.at > this.maxAgeMs) {
      this.pending = null;
      return null;
    }
    if (isProfilePickerTitle(windowTitle)) return null;
    const out = this.pending;
    this.pending = null;
    return out;
  }
  get size() {
    return this.pending ? 1 : 0;
  }
}

// ---- Connecting timeout/status ----------------------------------
const CONNECT_TIMEOUT_MS = 15000;
function connectingStatus(elapsedMs) {
  if (elapsedMs >= CONNECT_TIMEOUT_MS)
    return "Connection nahi ho paya. Chat chal rahi hai, mic dobara dabaiye.";
  if (elapsedMs >= 10000)
    return "Abhi bhi jud raha hai… internet slow lag raha hai, chat chal rahi hai.";
  if (elapsedMs >= 5000) return "Jud raha hai… thoda intezar, chat chal rahi hai.";
  return "Connecting…";
}

// Reject after ms instead of hanging on "Connecting…" forever.
// onTick(elapsedMs) fires every tickMs for a live status line.
function withConnectTimeout(promise, { ms = CONNECT_TIMEOUT_MS, tickMs = 5000, onTick } = {}) {
  const started = Date.now();
  let tick;
  if (onTick) {
    tick = setInterval(() => onTick(Date.now() - started), tickMs);
    tick.unref?.();
  }
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_, reject) => {
      const timer = setTimeout(
        () => reject(Error(connectingStatus(Math.max(ms, CONNECT_TIMEOUT_MS)))),
        ms,
      );
      timer.unref?.();
    }),
  ]).finally(() => clearInterval(tick));
}

module.exports = {
  isSecretFileRef,
  secretStepBlock,
  SECRET_REFUSAL,
  isProfilePickerTitle,
  profileIntent,
  parseUiMap,
  profileAvatarPoint,
  ProfileSearchQueue,
  CONNECT_TIMEOUT_MS,
  connectingStatus,
  withConnectTimeout,
};

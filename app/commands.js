const fs = require("node:fs");
const path = require("node:path");
const { spawn, execFile } = require("node:child_process");
const { quickCommand } = require("./languages");
const { shortcut } = require("./shortcuts");
const { matchHinglish } = require("./habit-ml");
const { cleanSearchQuery } = require("./browser-search");
const { isSecretFileRef } = require("./video-guard");
const folders = ["desktop", "downloads", "documents", "pictures", "videos"];
const programs = {
  calendar: ["Calendar", "outlookcal:"],
  mail: ["Mail", "mailto:"],
  calculator: ["Calculator", "calc.exe"],
  notes: ["Notes", "notepad.exe"],
  files: ["Finder", "explorer.exe"],
  browser: ["Safari", "https://www.google.com"],
  settings: ["System Settings", "ms-settings:"],
  music: ["Music", "spotify:"],
  camera: ["Photo Booth", "microsoft.windows.camera:"],
  spotify: ["Spotify", "spotify:"],
  chrome: ["Google Chrome", "chrome.exe"],
  brave: ["Brave", "brave.exe"],
  edge: ["Microsoft Edge", "msedge.exe"],
  cursor: ["Cursor", "Cursor.exe"],
  vscode: ["Visual Studio Code", "Code.exe"],
  slack: ["Slack", "slack:"],
  textedit: ["TextEdit", "notepad.exe"],
  notepad: ["TextEdit", "notepad.exe"],
};
const appNames = [...Object.keys(programs), ...folders];
// Names models often use for the same programs.
const aliases = {
  safari: "browser",
  "web browser": "browser",
  "default browser": "browser",
  "google chrome": "chrome",
  finder: "files",
  "file explorer": "files",
  "system settings": "settings",
  "system preferences": "settings",
  "photo booth": "camera",
  "apple music": "music",
  "microsoft edge": "edge",
  "visual studio code": "vscode",
  code: "vscode",
};
// "Chrome", "Google Chrome.app" and "Safari" mean listed programs.
function appName(text) {
  const name = text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\.app$/, "");
  return Object.hasOwn(aliases, name) ? aliases[name] : name;
}
// Every desktop driver accepts these chords.
const chordPattern =
  "(?:(?:primary|ctrl|alt|shift|meta)\\s*\\+\\s*){0,4}(?:[a-z0-9,./=[\\]-]|space|enter|tab|escape|backspace|delete|home|end|left|right|up|down|pageup|pagedown)";
const chordOnly = new RegExp("^" + chordPattern + "$", "i");

// Workflows also accept these prefixes but their values are case-sensitive.
// No wake word needed: commands work directly. An optional "Punch"
// (or old "TATA") prefix is accepted and stripped if present.
// Returns "" for a bare "Punch", otherwise the command text.
function wakeWord(input) {
  const text = String(input ?? "");
  const m = /^\s*(?:hey[,!]?\s+)?(?:punch|tata)\b[,!:.]?\s*/i.exec(text);
  return m ? text.slice(m[0].length) : text;
}
function withoutCommandPrefix(input) {
  return input
    .replace(/^(?:hey,?\s+)?(?:punch|tata),?\s+/i, "")
    .replace(/^(?:can|could)\s+you\s+/i, "")
    .replace(/^please,?\s+/i, "");
}
function spoken(input) {
  const text = input
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, "")
    .trim()
    .replace(/\s+/g, " ");
  return withoutCommandPrefix(text).replace(/,? please$/, "");
}
const chineseCommands = (language = "auto") =>
  ["auto", "zh", "zh-Hans", "zh-Hant"].includes(language);
const arrows = { 左: "left", 右: "right", 上: "up", 下: "down" };

// Close / volume / screenshot / find / search / copy / paste, offline.
// Returns an "offline" step for main.js, or null. Safe names only, so
// nothing here can inject shell commands.
function offlineCommand(text, platform = process.platform) {
  // Browser tabs are local shortcuts, never an app to kill or a model task:
  // "close this tab" must work offline and instantly (Ctrl/Cmd+W).
  if (/^(close|band karo) (this |the |ye |yeh )?(tab|page)$/.test(text) ||
      /^(ye |yeh )?(tab|page) band karo$/.test(text) ||
      text === "close tab" || text === "tab band karo")
    return { action: "press", text: "primary+w" };
  if (/^(new|naya) tab( kholo)?$/.test(text) || text === "tab kholo")
    return { action: "press", text: "primary+t" };
  if (/^(reopen|wapas kholo) (closed )?tab$/.test(text))
    return { action: "press", text: "primary+shift+t" };
  const close = /^close (?:(?:my|the) )?(.+?)$/.exec(text);
  if (close) {
    const name = appName(close[1]);
    if (Object.hasOwn(programs, name) || safeAppName(name))
      return { action: "offline", text: "close " + name };
    return null;
  }
  if (/^volume (up|down)$/.test(text) || text === "mute" || text === "unmute")
    return { action: "offline", text };
  // OpenUltron instant commands: answered/run locally, 0 API calls.
  if (
    /^(what(?:'s| is) the )?(time|samay|waqt)( kya hai| batao)?$/.test(text) ||
    /^(aaj )?(date|tarikh|din)( kya hai| batao)?$/.test(text)
  )
    return { action: "offline", text: "time" };
  const volSet = /^volume (\d{1,3})(?: percent|%)?$/.exec(text);
  if (volSet && Number(volSet[1]) <= 100)
    return { action: "offline", text: "volume " + Number(volSet[1]) };
  if (/^(awaz|aawaz|sound) (badhao|badao|tez karo)$/.test(text))
    return { action: "offline", text: "volume up" };
  if (/^(awaz|aawaz|sound) (kam karo|ghatao|dhire karo)$/.test(text))
    return { action: "offline", text: "volume down" };
  const brightSet = /^brightness (\d{1,3})(?: percent|%)?$/.exec(text);
  if (brightSet && Number(brightSet[1]) <= 100)
    return { action: "offline", text: "brightness " + Number(brightSet[1]) };
  if (/^brightness (up|badhao|tez karo)$/.test(text))
    return { action: "offline", text: "brightness up" };
  if (/^brightness (down|kam karo|ghatao)$/.test(text))
    return { action: "offline", text: "brightness down" };
  if (
    /^(lock( the)?( screen| pc| computer|laptop)?|screen lock karo|pc lock karo)$/.test(
      text,
    )
  )
    return { action: "offline", text: "lock" };
  if (text === "screenshot" || text === "take screenshot")
    return { action: "offline", text: "screenshot" };
  if (text === "copy") return { action: "press", text: "primary+c" };
  if (text === "paste") return { action: "press", text: "primary+v" };
  const find = /^find (.+)$/.exec(text);
  if (find && safeAppName(find[1]))
    return { action: "offline", text: "find " + find[1] };
  // Hinglish search: "search kro live news", "live news search karo",
  // "google kar do pizza menu" — the verb (kro/karo) is the command,
  // never part of the query.
  if (
    /^(?:search|google)\b/.test(text) ||
    /\b(?:search|google)\s+(?:kro|karo|kar do|karna)$/.test(text)
  ) {
    const query = cleanSearchQuery(text);
    if (query && query.length <= 200 && !/[<>]/.test(query))
      return { action: "offline", text: "search " + query };
    return null;
  }
  return null;
}

// A local command is usually one step; a few (find then type) are a
// short ordered batch. Callers normalise with asSteps().
function asSteps(step) {
  return Array.isArray(step) ? step : [step];
}
function local(input, language, platform = process.platform, hinglish) {
  // Open Skydive pattern: "find then type \"Sunset Ridge\"" (quotes
  // optional, voice has none) = Ctrl/Cmd+F + type, zero API calls.
  const findThenType = withoutCommandPrefix(String(input ?? "").trim()).match(
    /^find\s+(?:then\s+)?type\s+(?:"([^"]+)"|(.+?))\.?$/i,
  );
  if (findThenType) {
    const text = (findThenType[1] || findThenType[2] || "").trim();
    if (text)
      return [
        { action: "press", text: "primary+f" },
        { action: "type", text },
      ];
  }
  const typed = /^type ([\s\S]+)$/i.exec(input.trimStart());
  if (typed && typed[1].trim()) return { action: "type", text: typed[1] };
  const label = /^label ([\s\S]+)$/i.exec(input.trim());
  if (label) return { action: "label", text: label[1], x: 500, y: 400 };
  if (chineseCommands(language)) {
    const arrow = /^按下?向([左右上下])[键鍵][。！.!]?$/.exec(input.trim());
    if (arrow) return { action: "press", text: arrows[arrow[1]] };
  }
  const text = spoken(input);
  // Secret/API-key files are never opened or found, even when asked
  // by name ("open google api txt" opened a key file in live test).
  if (
    /^(?:open|find|kholo|khol)\b/.test(text) &&
    isSecretFileRef(text)
  )
    return { action: "offline", text: "secret-block" };
  const open = /^open (?:(?:my|the) )?(.+?)( folder)?$/.exec(text);
  if (open) {
    const name = appName(open[1]);
    if (
      folders.includes(name) ||
      (!open[2] && Object.hasOwn(programs, name)) ||
      // On Windows any safe app name can be tried via the app finder,
      // so "open brave" / "open notepad" never dies as Unsupported app.
      (!open[2] && platform === "win32" && safeAppName(name))
    )
      return { action: "open", text: name };
  }
  // Offline-first commands (Problem 7): no API key, no internet needed.
  // They run through the "offline" action in main.js.
  const offline = offlineCommand(text, platform);
  if (offline) return offline;
  const step = shortcut(text, platform);
  if (step) return step;
  // Keep punctuation keys (press primary+.) intact.
  const key = new RegExp("^press (" + chordPattern + ")$", "i");
  const chord = key.exec(input.trim()) || key.exec(text);
  if (chord) return { action: "press", text: chord[1] };
  if (text === "click") return { action: "click" };
  const record = /^record (\d+)(?: seconds?)?$/.exec(text);
  if (record) return { action: "record", seconds: +record[1] };
  const quick = quickCommand(input, language);
  if (quick) return quick;
  // Hinglish offline ML: "chrome kholo" -> "open chrome", then re-run.
  // Learned aliases (habitML) win when main.js passes its resolver.
  const mapped = (hinglish || matchHinglish)(text);
  if (mapped && mapped !== text) return local(mapped, language, platform);
  return undefined;
}

// Resolve a short follow-up only after a successful local scroll. Never infer
// clicks, target coordinates, or a direction from a model's previous actions.
class LocalCommands {
  constructor(now = () => performance.now(), hinglish) {
    this.now = now;
    this.hinglish = hinglish;
  }
  reset() {
    this.previous = null;
  }
  match(input, language = "auto") {
    const previous = this.previous;
    this.reset();
    if (
      previous &&
      this.now() - previous.at < 15000 &&
      (/^(?:a little more|a bit more|scroll a little more)$/.test(
        spoken(input),
      ) ||
        (chineseCommands(language) &&
          /^(?:再滚动一点|再滾動一點|再捲動一點)[。！？.!?]?$/.test(
            input.trim(),
          )))
    )
      return { action: "scroll", dy: previous.direction * 200 };
    return local(input, language, process.platform, this.hinglish);
  }
  completed(step) {
    if (Array.isArray(step)) return;
    if (step.action === "scroll" && step.dy)
      this.previous = { at: this.now(), direction: Math.sign(step.dy) };
  }
}
// Safe app names only: no shell metacharacters, so cmd start cannot inject.
function safeAppName(name) {
  return /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,60}$/u.test(String(name || ""));
}
// Standard Windows install folders, so Chrome etc. are found without PATH.
function windowsAppPaths(env = process.env) {
  const local = env.LOCALAPPDATA || "";
  const pf = env.ProgramFiles || "C:\\Program Files";
  const pf86 = env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  return {
    chrome: [
      path.win32.join(pf, "Google\\Chrome\\Application\\chrome.exe"),
      path.win32.join(pf86, "Google\\Chrome\\Application\\chrome.exe"),
      path.win32.join(local, "Google\\Chrome\\Application\\chrome.exe"),
    ],
    brave: [
      path.win32.join(pf, "BraveSoftware\\Brave-Browser\\Application\\brave.exe"),
      path.win32.join(local, "BraveSoftware\\Brave-Browser\\Application\\brave.exe"),
    ],
    edge: [
      path.win32.join(pf86, "Microsoft\\Edge\\Application\\msedge.exe"),
      path.win32.join(pf, "Microsoft\\Edge\\Application\\msedge.exe"),
    ],
    firefox: [
      path.win32.join(pf, "Mozilla Firefox\\firefox.exe"),
      path.win32.join(pf86, "Mozilla Firefox\\firefox.exe"),
    ],
    cursor: [path.win32.join(local, "Programs\\cursor\\Cursor.exe")],
    vscode: [
      path.win32.join(local, "Programs\\Microsoft VS Code\\Code.exe"),
      path.win32.join(pf, "Microsoft VS Code\\Code.exe"),
    ],
  };
}
// Scan Start Menu + Desktop .lnk shortcuts so ANY installed Windows app
// can be opened by name, even without PATH or a known install folder.
let shortcutCache = { at: 0, list: [] };
function shortcutDirs(env = process.env) {
  const dirs = [];
  if (env.APPDATA) dirs.push(path.join(env.APPDATA, "Microsoft","Windows","Start Menu","Programs"));
  if (env.ProgramData) dirs.push(path.join(env.ProgramData, "Microsoft","Windows","Start Menu","Programs"));
  if (env.USERPROFILE) dirs.push(path.join(env.USERPROFILE, "Desktop"));
  if (env.PUBLIC) dirs.push(path.join(env.PUBLIC, "Desktop"));
  return dirs;
}
function scanWindowsShortcuts(env = process.env, now = Date.now()) {
  if (now - shortcutCache.at < 5 * 60 * 1000 && shortcutCache.list.length)
    return shortcutCache.list;
  const list = [];
  const walk = (dir, depth) => {
    if (depth > 4 || list.length > 2000) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (/\.lnk$/i.test(e.name))
        list.push({ name: e.name.replace(/\.lnk$/i, ""), file: full });
    }
  };
  for (const d of shortcutDirs(env)) walk(d, 0);
  shortcutCache = { at: now, list };
  return list;
}
const normName = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function findWindowsShortcut(rawName, env = process.env) {
  const want = normName(rawName);
  if (!want) return null;
  const list = scanWindowsShortcuts(env);
  return (
    list.find((s) => normName(s.name) === want) ||
    list.find((s) => normName(s.name).startsWith(want)) ||
    list.find((s) => normName(s.name).includes(want)) ||
    null
  );
}
function spawnDetached(file, args = []) {
  return new Promise((resolve) => {
    try {
      const child = spawn(file, args, { detached: true, stdio: "ignore" });
      child.once("error", () => resolve(false));
      child.once("spawn", () => {
        child.unref();
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}
// Launch a Windows app by known path, known target, then cmd start
// (Start Menu / UWP / PATH apps). Resolves false instead of throwing,
// so voice chat stays alive on an unknown app.
async function launchWindowsApp(rawName) {
  const name = appName(String(rawName || ""));
  const known = windowsAppPaths();
  if (Object.hasOwn(known, name)) {
    const hit = known[name].find((p) => fs.existsSync(p));
    if (hit) return spawnDetached(hit);
  }
  const shortcutHit = findWindowsShortcut(name);
  if (shortcutHit)
    return new Promise((resolve) =>
      execFile("cmd.exe", ["/c", "start", "", shortcutHit.file],
        { windowsHide: true }, (err) => resolve(!err)));
  const target = Object.hasOwn(programs, name) ? programs[name][1] : name;
  if (!safeAppName(name) && target === name) return false;
  if (/\.exe$/i.test(target) && !target.includes("\\"))
    return spawnDetached(target).then(
      (ok) =>
        ok ||
        new Promise((resolve) =>
          execFile(
            "cmd.exe",
            ["/c", "start", "", target],
            { windowsHide: true },
            (err) => resolve(!err),
          ),
        ),
    );
  return new Promise((resolve) =>
    execFile(
      "cmd.exe",
      ["/c", "start", "", target],
      { windowsHide: true },
      (err) => resolve(!err),
    ),
  );
}

// Open a URL in a specific browser (the one the user is live in),
// never the Windows default — shell.openExternal would open Edge
// even while the user is working in Brave. Returns false when the
// browser exe is not found, so the caller can fall back honestly.
async function openUrlInBrowser(browser, url) {
  const paths = windowsAppPaths()[browser];
  if (!paths) return false;
  const exe = paths.find((p) => fs.existsSync(p));
  if (!exe) return false;
  return spawnDetached(exe, [url]);
}

// Verified Windows launch: ok:true only when the real .exe was found
// and spawned (or cmd start accepted it). The model must never claim
// an app opened unless this returned ok:true — Gemini Live used to
// say "Chrome has been opened" while nothing had launched.
async function openWindowsApp(rawName) {
  const name = appName(String(rawName || ""));
  if (name === "chrome") {
    const exe = windowsAppPaths().chrome.find((p) => fs.existsSync(p));
    if (!exe) return { ok: false, error: "Chrome not found on this PC." };
    return (await spawnDetached(exe))
      ? { ok: true, msg: "Opened Chrome." }
      : { ok: false, error: "Chrome could not start." };
  }
  return (await launchWindowsApp(name))
    ? { ok: true, msg: "Opened " + name + "." }
    : { ok: false, error: "Could not open " + name + ". Is it installed?" };
}

const actions = [
  "open",
  "offline",
  "move",
  "click",
  "double_click",
  "right_click",
  "scroll",
  "press",
  "type",
  "label",
  "box",
  "line",
  "copy_region",
  "record",
  "wait",
];
const number = { type: "number", minimum: 0, maximum: 1000 };
const maxSteps = 8;
const tool = {
  type: "function",
  name: "desktop",
  description: `Perform 1–${maxSteps} ordered actions per call, including waits. All positions and dimensions use 0 to 1000 on each axis. Inspect the new screen before the next batch.`,
  parameters: {
    type: "object",
    required: ["steps"],
    properties: {
      steps: {
        type: "array",
        minItems: 1,
        maxItems: maxSteps,
        items: {
          type: "object",
          required: ["action"],
          properties: {
            action: { type: "string", enum: actions },
            x: number,
            y: number,
            w: number,
            h: number,
            text: {
              type: "string",
              description:
                "Literal typing, label, shortcut or app name: " +
                appNames.join(", "),
            },
            dy: {
              type: "integer",
              description: "Scroll amount. Positive down.",
            },
            seconds: {
              type: "number",
              description: "Recording length, 1–15 seconds",
            },
          },
        },
      },
    },
  },
};
function validate(steps, platform = process.platform) {
  if (!Array.isArray(steps) || !steps.length || steps.length > maxSteps)
    throw Error(`Expected 1–${maxSteps} actions`);
  for (const s of steps) {
    if (!s || !actions.includes(s.action)) throw Error("Unsupported action");
    const { action: a, x, y, w, h } = s;
    if (
      ["open", "offline", "type", "press", "label"].includes(a) &&
      (typeof s.text !== "string" || !s.text || s.text.length > 5000)
    )
      throw Error("Invalid text");
    if (
      a === "offline" &&
      !/^(close [\p{L}\p{N}][\p{L}\p{N} ._-]{0,60}|volume (up|down|\d{1,3})|brightness (up|down|\d{1,3})|time|lock|mute|unmute|screenshot|find [\p{L}\p{N}][\p{L}\p{N} ._-]{0,60}|search [^<>]{1,200}|secret-block)$/u.test(
        s.text,
      )
    )
      throw Error("Unsupported offline command");
    if (a === "open") {
      const name = appName(s.text);
      // Unknown but safe names are tried by the Windows app finder.
      // Elsewhere the strict allowlist stays.
      if (
        !appNames.includes(name) &&
        !(platform === "win32" && safeAppName(name))
      )
        throw Error("Unsupported app");
      s.text = name;
    }
    if (a === "press" && !chordOnly.test(s.text.trim()))
      throw Error("Unsupported shortcut");
    if (a === "scroll" && (!Number.isInteger(s.dy) || Math.abs(s.dy) > 3000))
      throw Error("Invalid scroll amount");
    if (
      a === "record" &&
      (!Number.isInteger(s.seconds) || s.seconds < 1 || s.seconds > 15)
    )
      throw Error("Record 1–15 seconds");
    if (
      ["move", "label", "line", "box", "copy_region"].includes(a) ||
      x != null ||
      y != null
    ) {
      if (![x, y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1000))
        throw Error("Invalid position");
    }
    if (
      ["box", "line", "copy_region"].includes(a) &&
      (![w, h].every((n) => Number.isFinite(n) && n > 0) ||
        x + w > 1000 ||
        y + h > 1000)
    )
      throw Error("Invalid region");
  }
  return steps;
}
// Model output is untrusted and often imperfect: an empty batch, more
// than maxSteps actions, or one bad step must never kill voice/mic with
// "Expected 1-8 actions". Keep the valid steps (first maxSteps), drop
// the rest, and let the caller reply/retry when nothing valid remains.
function sanitizeSteps(steps, platform = process.platform) {
  if (!Array.isArray(steps)) return [];
  const clean = [];
  for (const step of steps) {
    if (clean.length >= maxSteps) break;
    try {
      clean.push(validate([{ ...step }], platform)[0]);
    } catch {}
  }
  return clean;
}
const FRIENDLY_ACTION_ERROR =
  "Samajh nahi aaya. Chhota sa command bolo, jaise: open chrome, close this tab.";
// A paused action (user took control, duplicate, step limit) ends only
// that action/turn — it must never stop voice or the microphone. A
// missing screen frame is the same class: the turn pauses with a clean
// status and voice stays alive instead of looping into stop().
function isPausedError(message) {
  return /^(Paused\b|Missing Gemini Live screen frame\b|Screen frame not ready\b)/.test(
    String(message || "").trim(),
  );
}
function isActionValidationError(message) {
  return /Expected 1|Unsupported action|Unsupported app|Unsupported offline|Unsupported shortcut|Invalid text|Invalid position|Invalid region|Invalid scroll|Record 1|Invalid .*tool|Action did not match|pointing request/i.test(
    String(message || ""),
  );
}
module.exports = {
  spoken,
  asSteps,
  withoutCommandPrefix,
  wakeWord,
  local,
  offlineCommand,
  LocalCommands,
  programs,
  folders,
  safeAppName,
  windowsAppPaths,
  scanWindowsShortcuts,
  findWindowsShortcut,
  launchWindowsApp,
  openWindowsApp,
  openUrlInBrowser,
  validate,
  sanitizeSteps,
  isPausedError,
  isActionValidationError,
  FRIENDLY_ACTION_ERROR,
  tool,
  maxSteps,
};

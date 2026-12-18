const {
  app,
  BrowserWindow,
  globalShortcut,
  dialog,
  Notification,
  ipcMain,
  screen,
  desktopCapturer,
  session,
  systemPreferences,
  safeStorage,
  clipboard,
  ClipboardItem,
  nativeImage,
  shell,
  Menu,
  Tray,
} = require("electron");
// The request must survive failed session detection. Exit before registering
// provider handlers or loading saved auto-listen preferences on any fallback.
const waylandOnly = process.env.Punch_WAYLAND_LOCAL === "1";
const linux = process.platform === "linux";
const driver = linux ? require("./linux").linux() : require("./native");
const { wayland } = driver;
if (waylandOnly && !wayland) {
  console.error(
    "Punch_WAYLAND_LOCAL requires a niri or Sway Wayland session.",
  );
  return app.exit(1);
}

const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { setTimeout: delay } = require("node:timers/promises");
const {
  languageCatalog,
  languageCode,
  languageInstructions,
  whisperLanguage,
} = require("./languages");
const {
  LocalCommands,
  folders,
  programs,
  validate,
  sanitizeSteps,
  isPausedError,
  isActionValidationError,
  FRIENDLY_ACTION_ERROR,
  wakeWord,
  openWindowsApp,
  openUrlInBrowser,
  asSteps,
} = require("./commands");
const Live = require("./realtime");
const { Gemini } = require("./gemini");
const LocalVision = require("./local-vision");
const MiniCPM = require("./minicpm");
const { Vercel, CustomGateway, gatewayModels } = require("./vercel");
const { DeepSeek, deepseekModels } = require("./deepseek");
const { ready, discover, localSetup } = require("./local-services");
const { Subscription, Server } = require("./codex");
const { OpenRouter, catalog } = require("./openrouter");
const {
  takeProviderEnvironment,
  availableKey,
  modelSettings,
  credentials,
  readKey,
  saveConfig,
  codexModels,
  liveModels,
  defaults,
} = require("./providers");
const { Updates } = require("./updates");
const { permissions, requestMicrophone } = require("./permissions");
const { compact, BarBounds } = require("./bar-bounds");
const { Visibility, watchActiveWindow } = require("./visibility");
const { Guard, needsReview } = require("./controls/guard");
const { Numbers, numberCommand } = require("./controls/numbers");
const { platformAccess } = require("./controls/platform");
const { pointTarget } = require("./controls/map");
const { isWorkflow, workflow } = require("./workflows");
const {
  approve,
  patchMatches,
  reviewing,
  reviewCount,
} = require("./controls/review");
const { paste } = require("./paste");
const { portalDisplay, portalSource } = require("./gnome");
const { Login, LOGIN_FLAG } = require("./login");
const {
  pointerMode,
  movedDuringAction,
  alignWindowsPointer,
} = require("./input-guard");
const { language, translate } = require("./i18n");
const chatBackend = require("./chat-backend");
const { createMemoryStore } = require("./memory");
const { createHabitML } = require("./habit-ml");
const {
  createRoutineRunner,
  matchRoutineCommand,
} = require("./routines");
const { playbookForWindow } = require("./playbooks");
const { quickWebLookup, webLookupQuery } = require("./web-knowledge");
const { loadRelevantKnowledge } = require("./knowledge-loader");
const { FrameRing } = require("./frame-ring");
const {
  StatusGate,
  PendingVoiceQueue,
  isTransientSessionError,
  designIntent,
  DESIGN_ASK,
} = require("./session-guard");
const {
  shouldAskUser,
  DoubleEscGuard,
  StepBudget,
  AUTO_OFF_MS,
} = require("./risk-gate");
const {
  parseReminder,
  createReminderStore,
  formatWhen,
} = require("./reminders");
const { LineParser, isCommandBlock } = require("./line-parser");
const { createRequestCapture } = require("./request-capture");
const {
  cleanSearchQuery,
  pickBrowser,
  browserFromTitle,
  searchUrl,
} = require("./browser-search");
const { runDoctor } = require("./doctor");
const {
  isSecretFileRef,
  secretStepBlock,
  SECRET_REFUSAL,
  isProfilePickerTitle,
  profileIntent,
  profileAvatarPoint,
  ProfileSearchQueue,
  connectingStatus,
  withConnectTimeout,
} = require("./video-guard");
const profileSearchQueue = new ProfileSearchQueue();
let wantedProfile = "Jojos Blocks";
let profilePicking = false;
const { buildReport } = require("./report");
const { runPublicTool } = require("./public-tools");
const { syncPublicApis, searchPublicApis } = require("./public-apis-catalog");
const {
  getActiveUiMap,
  createSkillLearner,
  deriveAppKey,
  parseSkillTeaching,
  universalUiContext,
} = require("./universal-ui");
// Punch knows its own name and talks like a friend, not a robot
// repeating "ready for your next command". It also targets exact
// labeled controls instead of blind-clicking small UI items.
const PUNCH_IDENTITY =
  "Your name is Punch, with a baby monkey logo. Be warm, natural, " +
  "and conversational like a friend in Hinglish/English, matching " +
  "the user's language. Never blind-click the first design item: " +
  "if no exact design type was named, ask which type first; if a " +
  "topic was named (like pizza menu), search that exact phrase " +
  "and open only a match. While a page loads wait silently up to " +
  "8-10 seconds and say load ho raha hai at most once. " +
  "For web search, strip Hindi verbs: 'search kro live news' means " +
  "search exactly 'live news', never 'kro live news'. Search in " +
  "the browser already open in front of the user (Brave stays " +
  "Brave) — never switch to Edge or another browser. " +
  "NEVER open, read, click into or copy secret/API-key files " +
  "(google api txt, api key, .env, credentials, password, token " +
  "files) even if asked or visible on the desktop; refuse in one " +
  "line and suggest Settings for keys. Browser profile picker: " +
  "choose Jojos Blocks by clicking its round avatar/card body " +
  "BELOW the name text, never the name text (rename), rename " +
  "field or three-dot menu; press Escape first if renaming. " +
  "After the profile opens, run the queued search in that profile. " +
  "friend—do not keep saying 'ready for your next command'. Before " +
  "clicking small UI items (Gmail rows, back vs reload, browser " +
  "tabs), check the active window name and target the exact labeled " +
  "control or shortcut instead of guessing blind coordinates. If a " +
  "target is not clearly visible on screen, say so calmly instead of " +
  "clicking blindly.";
// Title of the window in front right now ("" when unknown), used to
// pick that app's playbook and for the browser focus lock.
function activeWindowTitle() {
  try {
    return driver.activeTitle?.() || "";
  } catch {
    return "";
  }
}
// Universal UI Brain: live control map (name + exact coordinates) of
// the front Windows app, cached briefly so voice connect never waits
// on PowerShell; chat/typed commands refresh it before asking.
let skillLearner;
let uiMapCache = { at: 0, title: "", map: "" };
let uiMapRefreshing = null;
function refreshUiMap(timeoutMs = 1500) {
  if (process.platform !== "win32") return Promise.resolve("");
  if (Date.now() - uiMapCache.at < 4000) return Promise.resolve(uiMapCache.map);
  uiMapRefreshing ??= getActiveUiMap(timeoutMs)
    .then((map) => {
      uiMapCache = { at: Date.now(), title: activeWindowTitle(), map };
      return map;
    })
    .catch(() => "")
    .finally(() => {
      uiMapRefreshing = null;
    });
  return uiMapRefreshing;
}
function universalContext() {
  const title = activeWindowTitle();
  return universalUiContext({
    windowTitle: title,
    // Only reuse the cached map for the same window it was read from.
    uiMap: uiMapCache.title === title ? uiMapCache.map : "",
    learned: skillLearner?.getLearnedForWindow(title) || "",
  });
}
// "seekho: <tip>" saves a per-app skill for the front window.
function teachSkill(text) {
  const tip = parseSkillTeaching(text);
  if (!tip || !skillLearner) return "";
  const appKey = deriveAppKey(activeWindowTitle()) || "general";
  return skillLearner.learnAppSkill(appKey, tip)
    ? `Seekh liya! ${appKey} ke liye yaad rakh liya: ${tip}`
    : "";
}
let locale = "en";
const tr = (text, values) => translate(locale, text, values);
let visibility;
const provider = () =>
  config.provider || availableKey(config, providerEnv) || "chatgpt";
let auth;
async function account(login) {
  auth?.close("Sign-in cancelled.");
  const client = (auth = new Server());
  try {
    const list = async () =>
      codexModels((await client.request("model/list")).data);
    if (await client.account()) return await list();
    if (!login) return [];
    const { authUrl, loginId } = await client.request("account/login/start", {
      type: "chatgpt",
    });
    const url = new URL(authUrl);
    if (url.origin !== "https://auth.openai.com")
      throw Error("Unexpected sign-in location.");
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error("Sign-in timed out. Try again.")),
        180000,
      );
      client.onError = (message) => {
        clearTimeout(timer);
        reject(Error(message));
      };
      client.onEvent = ({ method, params }) => {
        if (method !== "account/login/completed" || params.loginId !== loginId)
          return;
        clearTimeout(timer);
        if (params.success) resolve(true);
        else reject(Error("Sign-in was cancelled."));
      };
      shell.openExternal(authUrl).catch((e) => {
        clearTimeout(timer);
        reject(e);
      });
    });
    return await list();
  } finally {
    client.close();
    if (auth === client) auth = null;
  }
}
const localOnlyMessage = "Try scroll, screenshot, open or label.";
function setupHandler(name, fn) {
  if (!waylandOnly) ipcMain.handle(name, fn);
}
setupHandler("account", (_, login) => account(login));
// Offline habit ML (Hinglish intents + learned aliases), created in
// whenReady once userData is known. Resolver reads it lazily.
let habitML;
let routineRunner;
let reminderStore;
let requestCapture;
const shortcuts = new LocalCommands(undefined, (text) =>
  habitML?.matchHinglish(text),
);
// Keep overlay bounds and input transparency under XWayland. Hyprland handles
// actual input and capture, including native Wayland clients.
// GNOME does the same through its desktop portal.
const compositor = Boolean(driver.hypr || driver.gnome);
if (compositor) app.commandLine.appendSwitch("ozone-platform", "x11");
// Electron selects Wayland or X11 before running this file. Let the GNOME
// relaunch pass the original environment to Punch itself, once.
const relaunch =
  driver.gnome &&
  !process.argv.includes("--stop") &&
  !process.argv.some((arg) => arg.startsWith("--ozone-platform="));
const providerEnv = relaunch ? {} : takeProviderEnvironment(process.env);
const mac = process.platform === "darwin";
let quitting = false;
app.on("before-quit", () => {
  quitting = true;
});
let bar,
  chatWindow,
  overlay,
  tray,
  live,
  voice = false,
  busy = false,
  epoch = 0,
  previous,
  escapeTime = 0,
  escapeTimer,
  idleTimer,
  clearMarks,
  stopActiveWatch;
let config = {},
  configPath,
  memoryStore,
  shortcut,
  barReady = false,
  startedAtLogin = false;
// Write preferences atomically and keep a backup, so a crash or power loss
// mid-write can never corrupt preferences.json and lose the saved API key.
function writeConfig(next = config) {
  if (!configPath) return;
  const tmp = configPath + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(next), { mode: 0o600 });
  fs.renameSync(tmp, configPath);
  try {
    fs.copyFileSync(configPath, configPath + ".bak");
  } catch {}
}
function readConfigFile(file) {
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    return saved && typeof saved === "object" ? saved : null;
  } catch {
    return null;
  }
}
const ui = (name, data) =>
  bar && !bar.isDestroyed() && bar.webContents.send("ui", name, data);
// One clean pill line; loading spam collapses to once per wait.
const statusGate = new StatusGate();
const pendingVoice = new PendingVoiceQueue();
const status = (text) => {
  const line = statusGate.accept(text);
  if (line !== null) ui("status", line);
};
const primary = () => screen.getPrimaryDisplay();
// On GNOME the person picks which display to share.
const shared = () => {
  if (!driver.gnome) return primary();
  const display = portalDisplay(screen.getAllDisplays(), driver.portal.bounds);
  if (!display) throw Error("Can't verify the display selected in GNOME.");
  return display;
};
const apiKey = () => readKey(provider(), config, safeStorage, providerEnv);
function actionCategory(step) {
  if (step?.action?.includes("click")) return "click";
  return step?.action || "";
}
const guard = new Guard({
  access: platformAccess(),
  bounds: () => {
    if (
      compositor ||
      (mac && !systemPreferences.isTrustedAccessibilityClient(false))
    )
      return null;
    const display = primary();
    if (mac) return display.bounds;
    if (linux && display.scaleFactor !== 1) return null;
    return linux
      ? display.bounds
      : screen.dipToScreenRect(null, display.bounds);
  },
  showLabel: mark,
  read: () => media("frame"),
  approve: async (proposal) => {
    let keyboard = false;
    const result = await approve(proposal, tr, {
      locale,
      display: shared(),
      globalKeys: !driver.gnome,
      onVisible: (visible) => {
        ui("review", visible);
        visibility.review(visible);
      },
      onShortcut: () => {
        keyboard = true;
      },
    });
    const allowed = !!result?.allow;
    requestCapture?.capture({
      source: "approval",
      kind: proposal.step?.action || "action",
      text: proposal.item?.name || proposal.step?.text || "",
      outcome: allowed ? "approved" : result?.reason || "cancelled",
    });
    if (allowed && result.always) {
      const type = actionCategory(proposal.step);
      if (type) {
        const allowedActions = {
          ...(config.allowedActions || {}),
          [type]: true,
        };
        config = { ...config, allowedActions };
        writeConfig(config);
      }
    }
    if (allowed && keyboard && driver.waitForApprovalRelease) {
      const origin = screen.getCursorScreenPoint();
      const window = driver.active();
      await driver.waitForApprovalRelease({
        signal: proposal.signal,
        interrupted: () =>
          bar.isDestroyed() ||
          bar.isFocused() ||
          !window ||
          driver.active() !== window ||
          movedDuringAction(
            config.pointerMode,
            origin,
            screen.getCursorScreenPoint(),
          ),
      });
    }
    // The click on Allow belongs to the review. Subsequent input still pauses.
    if (allowed && driver.gnome && !proposal.signal.aborted)
      await driver.reviewed();
    return allowed;
  },
  reviewMode: () => config.reviewMode || "all",
  isAllowed: (step) => !!config.allowedActions?.[actionCategory(step)],
  // Risk gate: safe clicks/types run directly, risky targets
  // (send/delete/pay/password…) still ask for confirmation.
  riskAsk: (step, label) =>
    shouldAskUser(
      step,
      label,
      agentMode(),
      config.allowedActions || {},
      config.reviewMode || "all",
    ),
  patchMatches,
});
// Freefall upgrade state: frame ring, double-Esc kill switch,
// Drive/Guide/Dry-run mode, stop flag checked before every step.
const frameRing = new FrameRing(5);
const doubleEsc = new DoubleEscGuard(1000);
let stopRequested = false;
function agentMode() {
  return ["drive", "guide", "dry-run"].includes(config.agentMode)
    ? config.agentMode
    : "drive";
}
function describeSteps(steps) {
  return steps
    .map(
      (s) =>
        s.raw ||
        [s.action, s.x != null ? `${s.x} ${s.y}` : "", s.text || ""]
          .filter(Boolean)
          .join(" "),
    )
    .join("\n");
}
// Six Clocks latency log: received -> parsed -> guard -> first
// action -> verified -> finished, one JSON line per batch in
// userData/runs.jsonl. No keys, no screen text, only timings.
function logClocks(entry) {
  try {
    const file = path.join(app.getPath("userData"), "runs.jsonl");
    fs.appendFileSync(
      file,
      JSON.stringify({ ts: Date.now(), mode: agentMode(), ...entry }) + "\n",
      { mode: 0o600 },
    );
  } catch {}
}
const numbers = new Numbers({
  guard,
  size: () => primary().bounds,
  show: (points) => mark({ action: "numbers", points }),
  hide: clearOverlay,
  click: (step) => act([step]),
  expire: () => {
    if (!busy && !voice) globalShortcut.unregister("Escape");
    if (!busy) status(tr("Numbers hidden."));
  },
});
let numberedEpoch;
async function navigate(command) {
  shortcuts.reset();
  if (command === "show" && voice && !live?.speech?.recognize)
    return tr("Stop live sharing before showing numbers.");
  const token = (numberedEpoch = epoch);
  try {
    if (command === "show" || Number.isInteger(command)) visibility.park();
    return tr(await numbers.run(command));
  } finally {
    if (numberedEpoch === token) numberedEpoch = undefined;
  }
}
const permissionState = () =>
  permissions(
    process.platform,
    systemPreferences,
    driver.hypr,
    undefined,
    undefined,
    driver.gnome,
  );
const login = new Login({ app });
const updates = new Updates({
  tr,
  app,
  dialog,
  shell,
  Notification,
  busy: () => busy || voice,
  beforeRestart: () => stop(),
  progress: (text) => {
    tray?.setToolTip(text || (voice ? listeningTip() : "Punch"));
    ui("updateProgress", text);
    if (chatWindow && !chatWindow.isDestroyed())
      chatWindow.webContents.send("ui", "updateProgress", text);
  },
  onReady: (version) => {
    ui("updateReady", version);
    if (chatWindow && !chatWindow.isDestroyed())
      chatWindow.webContents.send("ui", "updateReady", version);
    updateTrayMenu();
  },
});
setupHandler("checkUpdates", () => updates.check());
setupHandler("installUpdate", () => updates.installReady());
setupHandler("updateState", () => updates.ready?.version || null);
// Like update checks, pointer tolerance is available without a provider.
setupHandler("pointerMode", (_, mode) => {
  if (mode !== pointerMode(mode)) throw Error("Unknown pointer tolerance.");
  const next = { ...config, pointerMode: mode };
  writeConfig(next);
  config = next;
});
setupHandler("startAtLogin", (_, enabled) => {
  if (typeof enabled !== "boolean") throw Error("Choose on or off.");
  login.set(enabled);
  return login.enabled();
});
setupHandler("automaticUpdates", (_, enabled) => {
  const next = { ...config, automaticUpdates: enabled === true };
  writeConfig(next);
  config = next;
  updates.schedule(next.automaticUpdates);
});
function settings() {
  if (waylandOnly)
    return {
      wayland: true,
      locale,
      language: languageCode(config.language),
      languages: languageCatalog(),
    };
  // A broken autostart path must not stop the rest of Settings from loading.
  const loginStatus = login.status();
  return {
    version: app.getVersion(),
    packaged: app.isPackaged,
    automaticUpdates: config.automaticUpdates !== false,
    provider: provider(),
    locale,
    fallbackProvider: availableKey(config, providerEnv) || "gemini",
    defaults,
    models: modelSettings(config, providerEnv),
    liveModels,
    credentials: credentials(config, providerEnv),
    customBaseUrl: config.customBaseUrl || "",
    language: languageCode(config.language),
    languages: languageCatalog(),
    preferences: config.preferences || "",
    slow: !!config.slow,
    reviewMode: config.reviewMode || "all",
    agentMode: agentMode(),
    allowedActions: config.allowedActions || {},
    memoryCount: memoryStore ? memoryStore.getNotes().length : 0,
    shareControls: config.shareControls === true,
    pointerMode: pointerMode(config.pointerMode),
    speed: config.speed || "",
    shortcut,
    startAtLogin: loginStatus.enabled,
    startAtLoginAvailable: loginStatus.available,
    startAtLoginError: loginStatus.error,
    startedAtLogin,
    autoListen: !!config.autoListen,
    localVoice: !!config.localVoice,
    onboarded: !!config.onboarded,
    platform: process.platform,
    hypr: !!driver.hypr,
    gnome: !!driver.gnome,
    permissions: permissionState(),
  };
}
setupHandler("gatewayModels", async (_, id) => {
  const list = {
    vercel: gatewayModels,
    deepseek: async () =>
      deepseekModels(readKey("deepseek", config, safeStorage, providerEnv)),
  }[id];
  const [models, speech] = await Promise.all([
    list ? list().catch(() => []) : [],
    ready("whisper").then(
      () => true,
      () => false,
    ),
  ]);
  return { models, speech };
});
let routerList;
setupHandler("routerModels", async () => {
  routerList = await catalog();
  return routerList;
});
const openMicrophone = () =>
  shell.openExternal(
    "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
  );
setupHandler("permissions", async (_, action) => {
  if (action === "input" && mac) {
    systemPreferences.isTrustedAccessibilityClient(true);
    if (!systemPreferences.isTrustedAccessibilityClient(false))
      shell.openExternal(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
      );
  }
  if (action === "input" && driver.gnome) await testSharing();
  if (action === "screen" && mac)
    shell.openExternal(
      "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
    );
  if (action === "mic" && mac)
    await requestMicrophone(systemPreferences, openMicrophone);
  if (action === "mic" && process.platform === "win32")
    shell.openExternal("ms-settings:privacy-microphone");
  if (action === "help" && linux)
    shell.openExternal(
      "https://github.com/JojoBlock/TATA/blob/main/docs/linux.md",
    );
  return permissionState();
});
setupHandler("testScreen", async () => {
  if (driver.gnome) await testSharing();
  else if (driver.hypr) await capture();
  else return false;
  return true;
});
const layout = new BarBounds();
let showingSettings = false;
function position(height) {
  const bounds = bar.getBounds();
  const next = layout.fit(screen, bounds, height, showingSettings);
  if (Object.keys(next).some((key) => next[key] !== bounds[key]))
    bar.setBounds(next);
}
async function show() {
  if (!bar || bar.isDestroyed()) return;
  if (visibility) visibility.parked = false;
  if (!bar.isFocused()) {
    if (waylandOnly) {
      if (busy) stop();
      const { signal } = guard;
      const target = await wayland.target(signal).catch((error) => ({ error }));
      if (signal.aborted || bar.isDestroyed()) return;
      previous = target;
    } else previous = driver.active?.();
  }
  bar.show();
  bar.focus();
  ui("focus");
  if (waylandOnly && previous?.error) status(tr(previous.error.message));
}
// The bar stays above other windows, so it would cover GNOME's dialog.
async function share() {
  if (!driver.gnome) return;
  const token = epoch;
  if (!driver.ready() && bar.isVisible() && !visibility.held) {
    visibility.parked = true;
    bar.hide();
  }
  try {
    await driver.open();
  } finally {
    // After Stop, the bar may be hidden for the next request instead.
    if (token === epoch) visibility.restore();
  }
}
// Checking the permission isn't a reason to keep sharing.
async function testSharing() {
  const token = epoch;
  try {
    await share();
    await capture();
  } finally {
    if (token === epoch) {
      if (!busy && !voice) driver.close();
      show();
    }
  }
}
async function release() {
  await share();
  if (!bar || bar.isDestroyed()) return;
  if (!bar.isFocused()) {
    if (driver.gnome) await driver.release();
    return;
  }
  if (driver.hypr) {
    await driver.release();
    return;
  }
  if (linux) {
    bar.hide();
    bar.showInactive();
    if (driver.gnome) await driver.release();
    return;
  }
  bar.blur();
  if (previous) driver.focus?.(previous);
}
function onEscapeKey() {
  // Double-Esc kill switch: first Esc stops the current work,
  // second Esc inside 1s also hides the bar.
  if (doubleEsc.trigger()) {
    stopRequested = true;
    stop("Stopped (Esc x2).");
    bar.hide();
  } else {
    stopRequested = true;
    stop();
    watchEscape();
    clearTimeout(escapeTimer);
    escapeTimer = setTimeout(() => {
      if (!busy && !voice && !numbers.active)
        globalShortcut.unregister("Escape");
    }, 1050);
    status(tr("Paused · Esc again to close"));
  }
  escapeTime = Date.now();
}
function watchEscape() {
  if (!globalShortcut.isRegistered("Escape"))
    globalShortcut.register("Escape", onEscapeKey);
}
function clearOverlay() {
  clearTimeout(clearMarks);
  if (overlay && !overlay.isDestroyed()) {
    overlay.hide();
    overlay.webContents.send("clear");
  }
}
function cancel() {
  // Whisper interrupts at speech onset, before we know the next command.
  guard.reset(numbers.active);
  disarm();
  epoch++;
  ui("cancel");
  if (!numbers.active) clearOverlay();
}
function updateTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      ...(updates?.ready
        ? [
            {
              label: tr("Restart to update (v{version})", {
                version: updates.ready.version,
              }),
              click: () => updates.installReady(),
            },
            { type: "separator" },
          ]
        : []),
      { label: tr("Show Punch"), click: show },
      { label: "Punch Chat", click: () => openChat() },
      {
        label: voice ? tr("Stop listening") : tr("Start listening"),
        visible: !waylandOnly,
        click: () => {
          if (voice) {
            config = { ...config, autoListen: false };
            if (configPath)
              writeConfig(config);
            stop();
          } else {
            show();
            ui("startVoice");
          }
        },
      },
      {
        label: tr("Check for Updates…"),
        visible: !waylandOnly,
        click: () => updates.check(),
      },
      { type: "separator" },
      {
        label: tr("Quit Punch"),
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
}
function stop(message = "") {
  stopRequested = true;
  clearTimeout(micReconnectTimer);
  micReconnectAttempts = 0;
  numbers.clear();
  shortcuts.reset();
  clearTimeout(idleTimer);
  clearTimeout(escapeTimer);
  cancel();
  live?.close();
  live = null;
  // Ends GNOME's screen sharing. Only a new command or voice session opens it.
  driver.close?.();
  voice = busy = false;
  visibility?.restore();
  tray?.setToolTip("Punch");
  updateTrayMenu();
  globalShortcut.unregister("Escape");
  ui("reset");
  status(message);
}
function listeningTip() {
  return liveModels[provider()] || provider() === "minicpm"
    ? tr("Punch · Sharing screen and microphone")
    : tr("Punch · Listening");
}
// Voice turns sync into chat history + open chat window, so voice and
// chat share one conversation.
let lastVoicePartial = "";
function voiceLog(role, text) {
  const clean = String(text || "").trim().slice(0, 8000);
  if (!clean || !memoryStore) return;
  const history = memoryStore.getChatHistory();
  const last = history[history.length - 1];
  if (last?.role === role && last?.content === clean) return;
  memoryStore.saveChatHistory([...history, { role, content: clean }]);
  if (bar && !bar.isDestroyed())
    bar.webContents.send("voice-log", role, clean);
}
// Mic keep-alive reconnect: after a transient session drop, restart
// voice automatically with backoff (max 5 tries, reset whenever the
// user is heard speaking). Only an explicit Stop turns the mic off.
let micReconnectAttempts = 0;
let micReconnectTimer;
function scheduleMicReconnect() {
  if (!voice) return;
  clearTimeout(micReconnectTimer);
  if (micReconnectAttempts >= 5) {
    status("Mic jud nahi paya. Ek baar mic dabaiye, chat chal rahi hai.");
    return;
  }
  micReconnectAttempts++;
  micReconnectTimer = setTimeout(() => {
    if (voice && !live) ui("restartVoice");
  }, Math.min(1500 * micReconnectAttempts, 6000));
}
function finish(message) {
  pendingVoice.take(); // command completed, nothing left pending
  if (lastVoicePartial) { voiceLog("user", lastVoicePartial); lastVoicePartial = ""; }
  if (message) voiceLog("assistant", message);
  if (guard.unverified)
    message = tr("No visible change. Check the result before continuing.");
  guard.reset(numbers.active);
  visibility?.restore();
  tray?.setToolTip(voice ? listeningTip() : "Punch");
  disarm();
  busy = false;
  status(message);
  ui("busy", false);
  // Mic keep-alive: while voice is on there is NO idle auto-off —
  // the mic must never turn itself off while the user is speaking
  // or about to speak. Auto-off only closes a leftover session
  // after voice was explicitly stopped.
  clearTimeout(idleTimer);
  if (!voice) {
    if (!numbers.active) globalShortcut.unregister("Escape");
    ui("release");
    idleTimer = setTimeout(() => {
      if (voice) return; // voice restarted meanwhile: stay alive
      live?.close();
      live = null;
    }, AUTO_OFF_MS); // auto-off idle live session (voice off only)
  }
}
// A paused action stops only that action. Voice/mic keep running, so
// the user never has to press the mic again after a click pause.
function pauseAction(message) {
  busy = false;
  ui("busy", false);
  status(message);
}
// Chat and voice run together: while Punch is only listening or the
// model is deciding, normal mouse movement, clicking in the Punch
// bar/chat, focusing those windows and typing must never pause voice.
// A deliberate takeover is only checked while a desktop action is
// actually executing (see check() in execute()).
const cursor = () =>
  compositor ? driver.cursor() : screen.getCursorScreenPoint();
let monitor;
function disarm() {
  clearInterval(monitor);
  monitor = null;
}
function arm() {
  disarm();
}
function punchWindowFocused() {
  return (
    (bar && !bar.isDestroyed() && bar.isFocused()) ||
    (chatWindow && !chatWindow.isDestroyed() && chatWindow.isFocused())
  );
}
function cursorInPunchWindow(point) {
  for (const win of [bar, chatWindow]) {
    if (!win || win.isDestroyed() || !win.isVisible()) continue;
    const b = win.getBounds();
    if (
      point.x >= b.x &&
      point.x < b.x + b.width &&
      point.y >= b.y &&
      point.y < b.y + b.height
    )
      return true;
  }
  return false;
}
let requestId = 0;
const requests = new Map();
ipcMain.on("result", (_, id, value, error) => requests.get(id)?.(value, error));
async function capture() {
  const output = await driver.monitor();
  const shot = await driver.screenshot(output.name);
  const img = driver.gnome
    ? nativeImage.createFromBitmap(shot.image, {
        width: shot.width,
        height: shot.height,
      })
    : nativeImage.createFromBuffer(shot);
  if (img.isEmpty()) throw Error("No screen image from the desktop.");
  return img;
}
async function media(kind, arg) {
  if (driver.gnome && kind === "record") shared();
  if (compositor && kind !== "record") {
    let img = await capture();
    const { width, height } = img.getSize();
    if (kind === "crop") {
      const x = Math.floor((width * arg.x) / 1000),
        y = Math.floor((height * arg.y) / 1000);
      return img
        .crop({
          x,
          y,
          width: Math.max(1, Math.floor((width * arg.w) / 1000)),
          height: Math.max(1, Math.floor((height * arg.h) / 1000)),
        })
        .toDataURL();
    }
    if (Math.max(width, height) > 1440)
      img = img.resize(width >= height ? { width: 1440 } : { height: 1440 });
    return "data:image/jpeg;base64," + img.toJPEG(45).toString("base64");
  }
  return new Promise((resolve, reject) => {
    const id = ++requestId;
    const timer = setTimeout(
      () => requests.get(id)?.(null, "Screen capture timed out."),
      25000,
    );
    requests.set(id, (value, error) => {
      clearTimeout(timer);
      requests.delete(id);
      if (error) reject(Error(error));
      else resolve(value);
    });
    ui("media", { id, kind, arg, fresh: driver.gnome && kind === "record" });
  });
}
// Instant local frame, no internet: if the bar capture comes back empty
// (dedup, review, slow renderer), one desktopCapturer thumbnail keeps
// Gemini Live fed instead of looping on "Missing screen frame".
async function captureFallbackFrame() {
  try {
    const { size } = screen.getPrimaryDisplay();
    const sources = await desktopCapturer.getSources({
      types: ["screen"],
      // Open Skydive pattern: compact JPEG (~34% fewer bytes) so
      // fallback frames upload fast on slow Wi-Fi.
      thumbnailSize: {
        width: Math.min(size.width, 1024),
        height: Math.min(size.height, 576),
      },
    });
    const source =
      sources.find((s) => s.display_id === String(primary().id)) ||
      sources[0];
    const jpeg = source?.thumbnail?.toJPEG(45);
    const frame = jpeg?.length
      ? "data:image/jpeg;base64," + jpeg.toString("base64")
      : "";
    if (frame) frameRing.push(frame, { source: "fallback" });
    return frame;
  } catch {
    return "";
  }
}
function mark(s) {
  if (!overlay || overlay.isDestroyed()) return;
  if (!overlay.isVisible()) overlay.setBounds(shared().bounds);
  overlay.showInactive();
  overlay.webContents.send("mark", s);
  clearTimeout(clearMarks);
  if (s.action !== "numbers") clearMarks = setTimeout(clearOverlay, 7000);
}
async function openProgram(name) {
  if (folders.includes(name)) {
    const error = await shell.openPath(app.getPath(name));
    if (error) throw Error("Could not open the " + name + " folder.");
    return "Opened " + name + " folder.";
  }
  if (linux) return driver.launch(name);
  if (process.platform === "win32") {
    // Verified launch: ok only when the real app actually spawned.
    const opened = await openWindowsApp(name);
    if (!opened.ok) throw Error(opened.error);
    return opened.msg;
  }
  if (!Object.hasOwn(programs, name))
    throw Error("Could not open " + name + ". Is it installed?");
  const target = programs[name][mac ? 0 : 1];
  if (mac) await promisify(execFile)("/usr/bin/open", ["-a", target]);
  else if (target.endsWith(".exe"))
    await new Promise((resolve, reject) => {
      const child = require("node:child_process").spawn(target, [], {
        detached: true,
        stdio: "ignore",
      });
      child.once("error", reject);
      child.once("spawn", () => {
        child.unref();
        resolve();
      });
    });
  else await shell.openExternal(target);
}
// Offline-first actions (Problem 7): close / volume / screenshot /
// find / search with no API key and no internet. Text is validated in
// commands.js (safe names only), and every call uses execFile with an
// argument array — never a shell string built from user input.
async function offlineAction(text) {
  if (text === "secret-block") return SECRET_REFUSAL;
  const run = (file, args) =>
    promisify(execFile)(file, args, { windowsHide: true }).then(
      () => true,
      () => false,
    );
  const win = process.platform === "win32";
  // Instant commands (OpenUltron pattern): time, lock, brightness,
  // volume set — all local, no API key, no internet.
  if (text === "time") {
    const now = new Date();
    return (
      now.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) +
      ", " +
      now.toLocaleDateString("en-IN", {
        weekday: "long",
        day: "numeric",
        month: "long",
      })
    );
  }
  if (text === "lock") {
    const ok = win
      ? await run("rundll32.exe", ["user32.dll,LockWorkStation"])
      : mac
        ? await run("/usr/bin/pmset", ["displaysleepnow"])
        : await run("loginctl", ["lock-session"]);
    if (!ok) throw Error("Screen lock nahi ho paya.");
    return tr("Done");
  }
  const bright = /^brightness (up|down|\d{1,3})$/.exec(text);
  if (bright) {
    const value = bright[1];
    let ok = false;
    if (win) {
      // WMI brightness (laptop panels); desktop monitors may refuse.
      const script =
        value === "up" || value === "down"
          ? `$m=Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightness; $c=$m.CurrentBrightness; $n=[Math]::Max(0,[Math]::Min(100,$c ${value === "up" ? "+" : "-"} 10)); (Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods).WmiSetBrightness(1,$n)`
          : `(Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods).WmiSetBrightness(1,${Number(value)})`;
      ok = await run("powershell.exe", ["-NoProfile", "-Command", script]);
    } else if (mac) {
      // Brightness keys: 144 up, 145 down (set = repeated presses).
      const code = value === "down" ? 145 : 144;
      const presses =
        value === "up" || value === "down"
          ? 2
          : Math.max(1, Math.round(Number(value) / 6.25));
      const script =
        value === "up" || value === "down"
          ? `repeat ${presses} times\nkey code ${code}\nend repeat`
          : `repeat 16 times\nkey code 145\nend repeat\nrepeat ${presses} times\nkey code 144\nend repeat`;
      ok = await run("/usr/bin/osascript", [
        "-e",
        `tell application "System Events" to ${script}`,
      ]);
    } else {
      const arg =
        value === "up" ? "+10%" : value === "down" ? "10%-" : value + "%";
      ok = await run("brightnessctl", ["set", arg]);
    }
    if (!ok)
      throw Error(
        "Brightness change nahi hua. Laptop screen par try karo, external monitor par ye kaam nahi karta.",
      );
    return tr("Done");
  }
  const volSet = /^volume (\d{1,3})$/.exec(text);
  if (volSet) {
    const level = Math.min(100, Number(volSet[1]));
    let ok = false;
    if (win) {
      // No volume API without extra tools: media-key steps (~2% each).
      const ups = Math.round(level / 2);
      ok = await run("powershell.exe", [
        "-NoProfile",
        "-Command",
        `$s=New-Object -ComObject WScript.Shell; 1..50 | ForEach-Object { $s.SendKeys([char]174) }; 1..${Math.max(1, ups)} | ForEach-Object { $s.SendKeys([char]175) }`,
      ]);
    } else if (mac) {
      ok = await run("/usr/bin/osascript", [
        "-e",
        `set volume output volume ${level}`,
      ]);
    } else {
      ok = await run("pactl", [
        "set-sink-volume",
        "@DEFAULT_SINK@",
        level + "%",
      ]);
    }
    if (!ok) throw Error("Could not change the volume.");
    return tr("Done");
  }
  if (text === "volume up" || text === "volume down" || text === "mute" || text === "unmute") {
    if (win) {
      // WScript.Shell media keys: 175 up, 174 down, 173 mute toggle.
      const code = text === "volume up" ? 175 : text === "volume down" ? 174 : 173;
      const ok = await run("powershell.exe", [
        "-NoProfile",
        "-Command",
        `(New-Object -ComObject WScript.Shell).SendKeys([char]${code})`,
      ]);
      if (!ok) throw Error("Could not change the volume.");
    } else if (mac) {
      const script =
        text === "mute"
          ? "set volume output muted true"
          : text === "unmute"
            ? "set volume output muted false"
            : `set volume output volume ((output volume of (get volume settings)) ${text === "volume up" ? "+" : "-"} 10)`;
      if (!(await run("/usr/bin/osascript", ["-e", script])))
        throw Error("Could not change the volume.");
    } else {
      const arg =
        text === "mute"
          ? "1"
          : text === "unmute"
            ? "0"
            : text === "volume up"
              ? "+10%"
              : "-10%";
      const ok =
        text === "mute" || text === "unmute"
          ? await run("pactl", ["set-sink-mute", "@DEFAULT_SINK@", arg])
          : await run("pactl", ["set-sink-volume", "@DEFAULT_SINK@", arg]);
      if (!ok) throw Error("Could not change the volume.");
    }
    return tr("Done");
  }
  if (text === "screenshot") {
    if (win) {
      // Windows Snipping Tool overlay (Win+Shift+S equivalent).
      await shell.openExternal("ms-screenclip:");
    } else if (mac) {
      await run("/usr/sbin/screencapture", ["-i", "-c"]);
    } else {
      await driver.press("shift+printscreen").catch(() => {});
    }
    return tr("Done");
  }
  const [verb, ...rest] = text.split(" ");
  const target = rest.join(" ");
  if (verb === "close") {
    if (win) {
      const exe =
        Object.hasOwn(programs, target) && programs[target][1].endsWith(".exe")
          ? programs[target][1]
          : target.replace(/\s+/g, "") + ".exe";
      if (!(await run("taskkill.exe", ["/IM", exe, "/F"])))
        throw Error("Could not close " + target + ". Is it running?");
    } else if (mac) {
      const appName = Object.hasOwn(programs, target)
        ? programs[target][0]
        : target;
      if (
        !(await run("/usr/bin/osascript", [
          "-e",
          `tell application "${appName.replace(/"/g, "")}" to quit`,
        ]))
      )
        throw Error("Could not close " + target + ". Is it running?");
    } else if (!(await run("pkill", ["-x", target]))) {
      throw Error("Could not close " + target + ". Is it running?");
    }
    return tr("Done");
  }
  if (verb === "find") {
    if (win) {
      const ok = await run("explorer.exe", [
        "search-ms:query=" + encodeURIComponent(target),
      ]);
      // Explorer returns non-zero even when the search window opens.
      void ok;
    } else if (mac) {
      await run("/usr/bin/open", [
        "x-apple-find://?query=" + encodeURIComponent(target),
      ]);
    } else {
      await shell.openPath(app.getPath("home"));
    }
    return tr("Done");
  }
  if (verb === "search") {
    // Exact query only ("search kro live news" -> "live news"),
    // opened in the browser live in front of the user — Brave
    // stays Brave, never the Windows default (Edge).
    const query = cleanSearchQuery(target) || target;
    // Profile picker in front: queue the search, pick the profile
    // avatar first, then search inside that profile (same browser).
    if (isProfilePickerTitle(activeWindowTitle())) {
      profileSearchQueue.arm(query, requestedBrowser || "brave");
      status(`Profile khul raha hai, phir "${query}" search karunga…`);
      const picked = await chooseBrowserProfile(wantedProfile);
      const queued = profileSearchQueue.ready(activeWindowTitle());
      if (!picked || !queued)
        return "Profile picker par avatar tap kijiye, search yaad hai: " + query;
      return offlineAction("search " + queued.query);
    }
    const url = searchUrl(query);
    const browser = pickBrowser({
      title: activeWindowTitle(),
      requested: requestedBrowser,
    });
    if (browser) requestedBrowser = browser;
    const opened =
      win && browser ? await openUrlInBrowser(browser, url) : false;
    if (!opened) await shell.openExternal(url);
    return tr("Done");
  }
  throw Error("Unsupported offline command");
}
// Punch's own synthetic mouse move/click must never look like the
// user took control. For 500ms after Punch moves/clicks/scrolls, the
// pointer-takeover check is ignored.
let ignorePointerUntil = 0;
function markSyntheticMouse() {
  ignorePointerUntil = Date.now() + 500;
}
let executing;
// Focus lock: remember which browser the user asked for, so a click
// never lands in Edge when Chrome/Brave was requested. No beep spam
// on a wrong target — one clean text status, voice stays alive.
let requestedBrowser = "";
function focusLockCheck(step) {
  if (!requestedBrowser) return;
  if (!/click|type|press|scroll/.test(step.action)) return;
  const title = activeWindowTitle().toLowerCase();
  if (title.includes("microsoft edge") || title.includes("msedge")) {
    status(tr("Target screen par nahi mila, dobara try karein."));
    throw Error(
      "Paused · Target screen par nahi mila, dobara try karein.",
    );
  }
}
// Deterministic profile choice: read the live UI map, click the
// avatar below the profile name (never rename text/menu), retry
// while the picker loads. Returns true only when picker is gone.
async function chooseBrowserProfile(profile = wantedProfile) {
  if (process.platform !== "win32" || profilePicking) return false;
  profilePicking = true;
  try {
    return await chooseBrowserProfileInner(profile);
  } finally {
    profilePicking = false;
  }
}
async function chooseBrowserProfileInner(profile) {
  for (let attempt = 0; attempt < 8; attempt++) {
    if (!isProfilePickerTitle(activeWindowTitle())) return attempt > 0;
    uiMapCache = { at: 0, title: "", map: "" };
    const map = await refreshUiMap(2000).catch(() => "");
    const point = profileAvatarPoint(map, profile);
    if (point) {
      if (point.renaming) {
        await act([{ action: "press", text: "escape" }], true).catch(() => {});
        await delay(350);
      }
      const b = primary().bounds;
      const x = Math.max(0, Math.min(1000, ((point.x - b.x) * 1000) / b.width));
      const y = Math.max(0, Math.min(1000, ((point.y - b.y) * 1000) / b.height));
      status(`${profile} profile khol raha hu…`);
      await act([{ action: "click", x, y }], true).catch(() => {});
      await delay(900);
      if (!isProfilePickerTitle(activeWindowTitle())) return true;
    }
    await delay(700);
  }
  return !isProfilePickerTitle(activeWindowTitle());
}
async function act(steps, localOnly = false) {
  const receivedAt = Date.now();
  // Secret files: deterministic refusal, no step runs at all.
  if (secretStepBlock(steps, activeWindowTitle())) {
    status(SECRET_REFUSAL);
    return SECRET_REFUSAL;
  }
  // Profile picker: a model click aimed at the name/rename area is
  // replaced by the deterministic avatar click for Jojos Blocks.
  if (
    !profilePicking &&
    isProfilePickerTitle(activeWindowTitle()) &&
    Array.isArray(steps) &&
    steps.some((st) => String(st?.action || "").includes("click"))
  ) {
    const picked = await chooseBrowserProfile(wantedProfile);
    const queued = profileSearchQueue.ready(activeWindowTitle());
    if (queued) await offlineAction("search " + queued.query).catch(() => {});
    return picked
      ? wantedProfile + " profile khul gaya."
      : "Profile picker par " + wantedProfile + " ke avatar par tap kijiye.";
  }
  const clean = sanitizeSteps(steps);
  if (!clean.length) return FRIENDLY_ACTION_ERROR;
  // Guide / Dry-run never touch the desktop: they only describe
  // exactly what Drive mode would do.
  if (agentMode() !== "drive") {
    const list = describeSteps(clean);
    const msg =
      agentMode() === "guide"
        ? `Guide mode — ye steps khud karo:\n${list}`
        : `Dry-run — kuch chalaya nahi, ye hota:\n${list}`;
    status(msg.split("\n")[0]);
    logClocks({
      steps: clean.length,
      clocks: { received: 0, parsed: Date.now() - receivedAt, guard: null, firstAction: null, verified: null, finished: Date.now() - receivedAt },
    });
    return msg;
  }
  stopRequested = false;
  return runBatch(clean, localOnly, undefined, receivedAt);
}
// Line-by-line streaming executor: each finished command line runs
// as soon as it arrives; the stop flag is checked before every
// step, so Esc halts the stream mid-way.
async function executeLineStream(text) {
  const parser = new LineParser();
  const steps = [...parser.feed(text), ...parser.flush()];
  if (!steps.length) return FRIENDLY_ACTION_ERROR;
  const results = [];
  for (const step of steps) {
    if (stopRequested) {
      results.push("Stopped (Esc).");
      break;
    }
    results.push((await act([step], false)) || "Done.");
  }
  return results.join("\n");
}
// A workflow resolves names as the desktop changes. Keep ownership of the
// desktop and the expected pointer for the entire sequence, including waits.
async function runBatch(steps, localOnly, resolveStep, receivedAt = Date.now()) {
  if (executing === epoch || reviewing())
    throw Error("Paused · Another action is pending.");
  const token = (executing = epoch);
  const clocks = {
    received: 0,
    parsed: Date.now() - receivedAt,
    guard: null,
    firstAction: null,
    verified: null,
    finished: null,
  };
  try {
    const result = await execute(steps, localOnly, resolveStep, clocks, receivedAt);
    clocks.finished = Date.now() - receivedAt;
    logClocks({ steps: steps.length, clocks });
    return result;
  } catch (e) {
    clocks.finished = Date.now() - receivedAt;
    logClocks({ steps: steps.length, clocks, error: String(e?.message || e).slice(0, 120) });
    throw e;
  } finally {
    if (executing === token) executing = undefined;
  }
}
async function execute(steps, localOnly, resolveStep, clocks = {}, receivedAt = Date.now()) {
  disarm();
  if (!localOnly) shortcuts.reset();
  const token = epoch;
  const { signal } = guard;
  const bounds = compositor ? await driver.monitor() : primary().bounds;
  const mode = pointerMode(config.pointerMode);
  let last = await cursor(),
    result = "";
  const check = async (reviewed = false, keyboard = false) => {
    if (token !== epoch) throw Error("Cancelled");
    const current = await cursor();
    if (reviewed) last = current;
    if (token !== epoch) throw Error("Cancelled");
    // Only a large deliberate takeover during an executing action
    // pauses. Moving/clicking/typing in the Punch bar or chat (so
    // chat and voice can run together) never pauses, except that a
    // type/press step cannot run while the user is typing or a Punch
    // window has keyboard focus, or Punch's keys would land in chat.
    const tookPointer =
      Date.now() >= ignorePointerUntil &&
      movedDuringAction(mode, last, current) &&
      !punchWindowFocused() &&
      !cursorInPunchWindow(current);
    const keyboardConflict =
      keyboard && (punchWindowFocused() || driver.typing());
    if (tookPointer || keyboardConflict)
      throw Error("Paused · You took control");
    return current;
  };
  // Step budget: max 8 desktop steps per task, then stop and report
  // instead of looping on a stuck screen (OpenUltron pattern).
  const budget = new StepBudget();
  for (const [index, step] of steps.entries()) {
    budget.consume();
    // Stop-check before every step (Esc / double-Esc kill switch).
    if (stopRequested) throw Error("Cancelled");
    let s = step;
    if (resolveStep) {
      await check();
      s = await resolveStep(step, check);
      await check();
      if (!s) continue;
      validate([s]);
    }
    const a = s.action;
    if (token !== epoch) throw Error("Cancelled");
    const pointerInput = a.includes("click") || a === "scroll";
    let observed;
    if (!["label", "line", "box", "open", "offline", "record"].includes(a))
      observed = await check(false, a === "type" || a === "press");
    status(tr(a.replaceAll("_", " ") + "…"));
    // Approval may move the pointer. Preserve the original destination for
    // model clicks that omitted a position. Explicit built-in commands keep
    // their existing behavior, including the local scroll shortcut.
    if (!localOnly && a.includes("click") && s.x == null) {
      const x = ((last.x - bounds.x) * 1000) / bounds.width,
        y = ((last.y - bounds.y) * 1000) / bounds.height;
      if (!(x >= 0 && y >= 0 && x < 1000 && y < 1000))
        throw Error("Pointer outside the primary display.");
      s = { ...s, x, y };
    }
    const before = localOnly
      ? {}
      : await guard.before(s, check, { requireReview: !!resolveStep });
    if (clocks.guard == null) clocks.guard = Date.now() - receivedAt;
    if (clocks.firstAction == null) clocks.firstAction = Date.now() - receivedAt;
    if (token !== epoch || stopRequested) throw Error("Cancelled");
    const verify = async () => {
      if (localOnly) return;
      if (token !== epoch) throw Error("Cancelled");
      const feedback = await guard.after(s, index < steps.length - 1);
      clocks.verified = Date.now() - receivedAt;
      if (feedback) result = [result, feedback].filter(Boolean).join(" ");
    };
    if (before.pressed) {
      await delay(55);
      await verify();
      if (guard.unverified) break;
      continue;
    }
    if (["label", "box", "line"].includes(a)) {
      mark(s);
      continue;
    }
    if (a === "copy_region") {
      const data = await media("crop", s);
      await check();
      const prefix = "data:image/png;base64,";
      if (!data.startsWith(prefix)) throw Error("Expected a PNG screenshot");
      const image = new Blob(
        [Buffer.from(data.slice(prefix.length), "base64")],
        {
          type: "image/png",
        },
      );
      await clipboard.write([new ClipboardItem({ "image/png": image })]);
      result = localOnly ? tr("Screenshot copied") : "Screenshot copied";
      continue;
    }
    if (a === "record") {
      const data = await media("record", s.seconds);
      if (token !== epoch) return;
      const file = path.join(
        app.getPath("videos"),
        "Punch-" + Date.now() + ".webm",
      );
      await fs.promises.writeFile(file, Buffer.from(data));
      result = localOnly
        ? tr("Saved {file}", { file })
        : "Saved " + path.basename(file);
      continue;
    }
    focusLockCheck(s);
    if (a === "open") {
      const wanted = String(s.text || "").toLowerCase();
      if (wanted.includes("chrome")) requestedBrowser = "chrome";
      else if (wanted.includes("brave")) requestedBrowser = "brave";
      else if (wanted.includes("edge")) requestedBrowser = "";
      result = (await openProgram(s.text)) || "Opened " + s.text + ".";
      if (!localOnly) await delay(220);
      await verify();
      if (guard.unverified) break;
      continue;
    }
    if (a === "offline") {
      result = await offlineAction(s.text);
      continue;
    }
    if (a === "wait") {
      await delay(400);
      continue;
    }
    if (mac && !systemPreferences.isTrustedAccessibilityClient(false))
      throw Error("Allow Accessibility in Settings to control apps.");
    if (s.x != null && (a === "move" || pointerInput)) {
      const p = {
        x:
          bounds.x +
          Math.min(bounds.width - 1, Math.round((s.x * bounds.width) / 1000)),
        y:
          bounds.y +
          Math.min(bounds.height - 1, Math.round((s.y * bounds.height) / 1000)),
      };
      const start = last;
      const frames = config.slow ? 16 : 1;
      for (let i = 1; i <= frames; i++) {
        await check();
        last = {
          x: Math.round(start.x + ((p.x - start.x) * i) / frames),
          y: Math.round(start.y + ((p.y - start.y) * i) / frames),
        };
        markSyntheticMouse();
        await driver.move(
          mac || compositor ? last : screen.dipToScreenPoint(last),
        );
        markSyntheticMouse();
        if (frames > 1) await delay(12);
      }
      if (a.includes("click")) await delay(15);
      if (
        a.includes("click") ||
        (a === "scroll" && process.platform === "win32")
      )
        observed = await check();
    }
    if (pointerInput) {
      if (visibility.park(last)) {
        await delay(35);
        observed = await check();
      }
      if (process.platform === "win32") {
        markSyntheticMouse();
        alignWindowsPointer(last, observed, screen, driver.move, mode);
        markSyntheticMouse();
      }
    }
    if (a.includes("click")) {
      if (!localOnly) {
        await guard.recheck(before, s);
        const current = await check();
        if (process.platform === "win32") {
          markSyntheticMouse();
          alignWindowsPointer(last, current, screen, driver.move, mode);
          markSyntheticMouse();
        }
      }
      markSyntheticMouse();
      await driver.click(
        last,
        a === "right_click" ? "right" : "left",
        a === "double_click" ? 2 : 1,
      );
      markSyntheticMouse();
      last = await cursor();
    }
    if (a === "scroll") {
      await check();
      markSyntheticMouse();
      await driver.scroll(s.dy);
      markSyntheticMouse();
    }
    if (a === "press") {
      // Otherwise our global stop shortcut intercepts Escape before it
      // reaches the active app (e.g. leaving a text box in Excalidraw).
      const sendEscape =
        s.text.trim().toLowerCase() === "escape" &&
        globalShortcut.isRegistered("Escape");
      if (sendEscape) globalShortcut.unregister("Escape");
      try {
        await driver.press(s.text);
      } finally {
        if (sendEscape && token === epoch && (busy || voice)) watchEscape();
      }
    }
    if (a === "type" && driver.gnome && !(await driver.typable(s.text)))
      // Terminals paste from the selection, other apps from the clipboard.
      await paste(s.text, {
        places: [clipboard, clipboard.selection],
        ClipboardItem,
        signal,
        beforeSend: async () => {
          await delay(60);
          await check(false, true);
        },
        send: async () => {
          await driver.paste();
          await delay(250);
        },
      });
    else if (a === "type") {
      for (const chunk of linux && !driver.gnome
        ? [s.text]
        : s.text.match(/.{1,60}/gsu)) {
        await check(false, true);
        await driver.type(chunk);
        await delay(12);
      }
    }
    if (!localOnly) await delay(config.slow ? 250 : 55);
    await verify();
    if (guard.unverified) break;
  }
  return result;
}
function configured() {
  return Boolean(config.provider || availableKey(config, providerEnv));
}
// Identity + front-app playbook + learned skills + live UI map +
// memory. Refreshed at connect and before typed model requests.
function sessionPreferences() {
  refreshUiMap().catch(() => {});
  return [
    PUNCH_IDENTITY,
    // Only the front app's playbook goes in, keeping the prompt
    // short and fast; refreshed each time a session connects.
    playbookForWindow(activeWindowTitle()),
    universalContext(),
    "Never say an app is opened unless the open tool returned ok: true. If it failed, say it failed.",
    languageInstructions(config.language),
    memoryStore?.formatPromptContext({
      config,
      provider: provider(),
      model: modelSettings(config, providerEnv)?.[provider()],
      includeRecentChat: true,
    }),
  ]
    .filter(Boolean)
    .join("\n\n");
}
function connect() {
  if (waylandOnly) throw Error(tr(localOnlyMessage));
  if (!configured())
    throw Error(
      tr(
        "Choose a connection in Settings and save before sharing your screen.",
      ),
    );
  clearTimeout(idleTimer);
  if (live) return live;
  const mode = provider();
  const key = apiKey();
  if (mode === "vercel" && !key)
    throw Error(tr("Add your Vercel AI Gateway API key in Settings."));
  if (mode === "deepseek" && !key)
    throw Error(tr("Add your DeepSeek API key in Settings."));
  if (mode === "openrouter" && !key)
    throw Error(tr("Add your OpenRouter API key in Settings."));
  if (mode === "api" && !key)
    throw Error(
      tr("Add an OpenAI API key in Settings for voice and screen requests."),
    );
  const Client = {
    chatgpt: Subscription,
    api: Live,
    gemini: Gemini,
    routerlive: Gemini,
    ollama: LocalVision,
    studio: LocalVision,
    minicpm: MiniCPM,
    openrouter: OpenRouter,
    vercel: Vercel,
    deepseek: DeepSeek,
    custom: CustomGateway,
  }[mode];
  let settled;
  function prepare() {
    if (!reviewing() && visibility.park()) {
      tray.setToolTip(voice ? listeningTip() : tr("Punch · Working"));
      settled = delay(55);
    }
  }
  return (live = new Client(key, {
    prepare,
    tr,
    provider: mode,
    model: modelSettings(config, providerEnv)[mode],
    ...(mode === "custom" ? { baseUrl: config.customBaseUrl } : {}),
    speed: config.speed,
    selected: (model) => ui("model", model),
    audioEnabled: !!config.routerAudio,
    localVoice: mode === "chatgpt" && !!config.localVoice,
    language: languageCode(config.language),
    preferences: sessionPreferences(),
    cancel,
    shortcuts,
    workflow: (text) =>
      isWorkflow(text) ? runWorkflow(text, true) : undefined,
    observe: (frame, share = true) =>
      guard.observe(frame, share && config.shareControls === true),
    point: (text) => guard.point(text, config.language),
    partial: (text) => {
      micReconnectAttempts = 0; // user speaking: session is healthy
      if (text?.trim()) {
        lastVoicePartial = text.trim();
        pendingVoice.push(lastVoicePartial);
      }
      ui("partial", text);
    },
    // Reconnected after a hiccup: confirm the interrupted command
    // instead of dropping it or running it blindly.
    onReconnect: () => {
      const [pending] = pendingVoice.take();
      status(
        pending
          ? `Dobara jud gaya. Aapne kaha tha: "${pending}" — boliye, karu?`
          : "Dobara jud gaya, sun raha hu…",
      );
    },
    numbers: (text) => {
      const command = numberCommand(text, numbers.active);
      if (command !== undefined) return navigate(command);
      numbers.clear();
    },
    act: (steps, localOnly) =>
      act(steps, !!localOnly && !steps.some((s) => needsReview(s))),
    done: finish,
    preview: () => visibility?.restore(),
    error: (message) => {
      if (isPausedError(message)) return pauseAction(message);
      if (isTransientSessionError(message)) {
        // Screen/connection hiccup: chat stays open, voice command
        // is kept for confirmation, session is NOT torn down.
        busy = false;
        ui("busy", false);
        live = null;
        const [pending] = pendingVoice.take();
        status(
          pending
            ? `Connection ruk gaya, chat chal rahi hai. Aapka command yaad hai: "${pending}" — mic dobara jod raha hu…`
            : "Connection ruk gaya, chat chal rahi hai. Mic dobara jod raha hu…",
        );
        // Mic keep-alive: reconnect by itself, the user never has
        // to press the mic again after a hiccup.
        scheduleMicReconnect();
        return;
      }
      stop(message);
      if (
        mode === "chatgpt" &&
        /Sign in with ChatGPT|available ChatGPT vision model|Codex CLI/.test(
          message,
        )
      )
        ui("reconnect");
    },
    status: (text) => {
      busy = true;
      ui("busy", true);
      watchEscape();
      status(text);
    },
    fallbackFrame: captureFallbackFrame,
    frame: async (background = false) => {
      const token = epoch;
      // Keep the sharing indicator and Stop button visible between commands.
      if (background !== true) prepare();
      await settled;
      if (token !== epoch || reviewing()) return "";
      const count = reviewCount();
      let frame =
        (background !== true && guard.takeFrame()) ||
        (await media(
          "frame",
          background === true ? "background" : undefined,
        ).catch(() => ""));
      // Frame ring: every real frame is timestamped in RAM. A
      // directly requested frame must never come back empty while
      // the session is alive — ring first, then one fresh capture.
      // Background frames pass the change-gate so unchanged screens
      // skip upload on slow internet (4s keepalive).
      if (frame) frameRing.push(frame, { background: background === true });
      if (background === true) {
        if (!frame || !frameRing.shouldUpload(frame)) return "";
      } else if (!frame && token === epoch && !reviewing()) {
        frame = await frameRing.readOrFallback(captureFallbackFrame);
      }
      return token === epoch && count === reviewCount() && !reviewing()
        ? frame
        : "";
    },
    arm,
  }));
}
ipcMain.handle("settings", settings);
// Chat lives inside the bar itself now — no separate window ever opens.
function openChat() {
  show();
  ui("openInlineChat");
}
ipcMain.on("openChat", () => openChat());
ipcMain.handle("chat", async (event, history) => {
  const clean = (Array.isArray(history) ? history : [])
    .filter((m) => m && ["user", "assistant"].includes(m.role) && typeof m.content === "string")
    .slice(-30)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 8000) }));
  const last = clean[clean.length - 1];
  if (last?.role === "user") memoryStore?.learnFromText(last.content);
  const saveTurn = (reply) => {
    if (memoryStore && last?.role === "user" && typeof reply === "string")
      memoryStore.saveChatHistory([
        ...memoryStore.getChatHistory(),
        last,
        { role: "assistant", content: reply },
      ]);
    return reply;
  };
  // Desktop actions from chat need no wake word: a known local command
  // (for example "open calculator") runs directly; anything else chats.
  if (last?.role === "user") {
    const command = wakeWord(last.content).trim();
    if (!command)
      return saveTurn(
        "Yes? Tell Punch what to do, for example: open calculator.",
      );
    // Simple greetings answer instantly on the laptop — no API call,
    // no "…" hang on slow Wi-Fi.
    if (/^(?:hi|hello|hey|namaste|hii+|hola)[!. ]*$/i.test(command)) {
      const quick = "Hello Aarif! Batao kya kaam karna hai?";
      event.sender.send("chat-chunk", quick);
      return saveTurn(quick);
    }
    // Command-line block (click 500 500 / type "hi" / press enter,
    // one per line) executes line by line instantly, no cloud call.
    if (isCommandBlock(command)) {
      stopRequested = false;
      const reply = await executeLineStream(command).catch((e) => e.message);
      event.sender.send("chat-chunk", reply);
      return saveTurn(reply);
    }
    // "seekho: <tip>" teaches Punch a skill for the front app.
    const taught = teachSkill(command);
    if (taught) {
      event.sender.send("chat-chunk", taught);
      return saveTurn(taught);
    }
    // "py: <code>" runs on the laptop's own Python, fully offline.
    const { pythonCodeFrom, runPython } = require("./python-bridge");
    const pyCode = pythonCodeFrom(command);
    if (pyCode) {
      const result = await runPython(pyCode);
      const reply = result.ok
        ? result.output
        : "Python error:\n" + result.output;
      event.sender.send("chat-chunk", reply);
      return saveTurn(reply);
    }
    // Request capture (local file, Twring pattern): nothing Aarif
    // asks for is lost if chat closes or the app restarts.
    requestCapture?.capture({ source: "chat", text: command });
    if (/^(requests?|request file)( dikhao| dikha| batao)?[?.!]*$/i.test(command)) {
      const rows = requestCapture?.recent(10) || [];
      const msg = rows.length
        ? "Last requests (file: requests.jsonl):\n" +
          rows.map((r) => `- [${r.source}] ${r.text}${r.outcome ? " (" + r.outcome + ")" : ""}`).join("\n")
        : "Abhi koi request capture nahi hui.";
      event.sender.send("chat-chunk", msg);
      return saveTurn(msg);
    }
    // Secret/API-key files: refuse, never open/read (live-test bug).
    if (
      /\b(open|kholo|khol|read|padho|dikhao|show)\b/i.test(command) &&
      isSecretFileRef(command)
    ) {
      event.sender.send("chat-chunk", SECRET_REFUSAL);
      return saveTurn(SECRET_REFUSAL);
    }
    // Brave/Chrome profile + queued search: open browser, click the
    // Jojos Blocks avatar (not rename text), then search in profile.
    const profile = profileIntent(command);
    if (profile.action === "profile" && profile.profile) {
      wantedProfile = profile.profile;
      requestedBrowser = profile.browser;
      if (profile.query) profileSearchQueue.arm(profile.query, profile.browser);
      await openProgram(profile.browser).catch(() => {});
      await delay(1200);
      const picked = await chooseBrowserProfile(profile.profile);
      const queued = profileSearchQueue.ready(activeWindowTitle());
      let msg;
      if (picked && queued) {
        await offlineAction("search " + queued.query).catch(() => {});
        msg = `${profile.profile} profile khul gaya, "${queued.query}" search kar diya.`;
      } else if (picked) {
        msg = profile.profile + " profile khul gaya.";
      } else {
        msg =
          "Profile picker khula hai Aarif, " +
          profile.profile +
          " ke avatar par tap kijiye" +
          (profile.query ? `, phir "${profile.query}" search yaad hai.` : ".");
      }
      event.sender.send("chat-chunk", msg);
      return saveTurn(msg);
    }
    // Design requests: no exact type -> ask first (never blind-open
    // a blank Video Editor); named topic -> exact search instruction.
    const design = designIntent(command);
    if (design.action === "ask") {
      event.sender.send("chat-chunk", DESIGN_ASK);
      return saveTurn(DESIGN_ASK);
    }
    if (design.action === "search")
      status(`Searching "${design.query}"…`);
    // Reminders (local only): "remind me in 10 minutes to X",
    // "10 minute baad yaad dilana X", "reminders", "reminder cancel".
    const reminder = parseReminder(command);
    if (reminder && reminderStore) {
      const item = reminderStore.add(reminder.delayMs, reminder.text);
      const msg = `Theek hai Aarif, ${formatWhen(item.at)} ${item.channel === "ring" ? "📞 ring karke" : "💬 message se"} yaad dila dunga: ${item.text}`;
      event.sender.send("chat-chunk", msg);
      return saveTurn(msg);
    }
    if (/^reminders?[?.!]*$/i.test(command) && reminderStore) {
      const list = reminderStore.list();
      const msg = list.length
        ? list
            .map((r) => `- ${r.channel === "ring" ? "📞" : "💬"} ${r.text} (${formatWhen(r.at)})`)
            .join("\n")
        : "Koi reminder nahi hai. Bolo: remind me in 10 minutes to drink water";
      event.sender.send("chat-chunk", msg);
      return saveTurn(msg);
    }
    if (/^reminders?\s+(cancel|clear|hatao)[!. ]*$/i.test(command) && reminderStore) {
      const n = reminderStore.clear();
      const msg = n ? `${n} reminder cancel kar diye.` : "Koi reminder tha hi nahi.";
      event.sender.send("chat-chunk", msg);
      return saveTurn(msg);
    }
    // Morning/weather brief: "aaj ka brief", "brief do", "weather brief"
    // = time + Jalore weather (zero-key) + pending reminders, one reply.
    if (/^(aaj ka |morning |weather )?brief( do| batao)?[?.!]*$/i.test(command)) {
      const now = new Date();
      const lines = [
        "Namaste Aarif! " +
          now.toLocaleDateString("en-IN", {
            weekday: "long",
            day: "numeric",
            month: "long",
          }) +
          ", " +
          now.toLocaleTimeString("en-IN", {
            hour: "numeric",
            minute: "2-digit",
          }),
      ];
      const weather = await runPublicTool("weather jalore").catch(() => null);
      if (weather) lines.push("Mausam: " + weather);
      const pending = reminderStore?.list() || [];
      lines.push(
        pending.length
          ? "Reminders: " +
              pending.map((r) => `${r.text} (${formatWhen(r.at)})`).join(", ")
          : "Aaj koi reminder nahi hai.",
      );
      const msg = lines.join("\n");
      event.sender.send("chat-chunk", msg);
      return saveTurn(msg);
    }
    // Routines, paste vault and Downloads helpers run offline, before
    // any local shortcut or cloud/API model is consulted.
    const routine = matchRoutineCommand(command);
    if (routine && routineRunner) {
      habitML?.record(command);
      return saveTurn(await routineRunner.execute(routine));
    }
    // Zero-key public APIs answer before cloud AI: currency, weather,
    // dictionary, pincode, wiki, plus the cached public-apis catalog
    // ("sync apis" once, then "free weather api" offline anytime).
    if (/^(?:sync apis|apis update karo)[!. ]*$/i.test(command)) {
      let msg;
      try {
        const count = await syncPublicApis(app.getPath("userData"));
        msg = `Synced ${count} public APIs into local cache. Ab "free weather api" jaisa kuch poochho.`;
      } catch {
        msg = "APIs sync nahi ho paya. Internet check karke dobara bolo: sync apis";
      }
      event.sender.send("chat-chunk", msg);
      return saveTurn(msg);
    }
    const apiMatch = command.match(/^free\s+(.+?)\s+api[?.!]*$/i);
    if (apiMatch) {
      const hits = searchPublicApis(app.getPath("userData"), apiMatch[1]);
      const msg = hits.length
        ? hits
            .map((h) => `- ${h.name} (${h.category}): ${h.desc} — ${h.url}`)
            .join("\n")
        : "No cached match. Pehle 'sync apis' bolo, ya doosra keyword try karo.";
      event.sender.send("chat-chunk", msg);
      return saveTurn(msg);
    }
    const publicReply = await runPublicTool(command);
    if (publicReply) {
      event.sender.send("chat-chunk", publicReply);
      return saveTurn(publicReply);
    }
    const { local } = require("./commands");
    // Local/offline commands run even with no API key and no internet,
    // instantly on the laptop — never through the cloud model.
    const step = local(command, config.language, process.platform, (text) =>
      habitML?.matchHinglish(text),
    );
    if (step) {
      habitML?.record(habitML.matchHinglish(command) || command);
      if (["open", "offline"].includes(step.action)) {
        try {
          return saveTurn((await act([step], true)) || "Done.");
        } catch (e) {
          return saveTurn(e.message);
        }
      }
      ipcMain.emit("command", { sender: bar?.webContents }, command);
      return saveTurn(
        "Working on it: " + command + ". Watch the Punch bar for progress.",
      );
    }
  }
  const info = chatBackend.route(
    provider(),
    (id) => readKey(id, config, safeStorage, providerEnv),
    modelSettings(config, providerEnv),
    config.customBaseUrl || "",
  );
  event.sender.send("chat-model", info?.label || "Chat");
  // Fresh topic/software questions get a free live web summary in
  // context, no extra API key. Ordinary chat makes no lookup call.
  const lookupQuery =
    last?.role === "user" ? webLookupQuery(last.content) : "";
  const webSummary = lookupQuery
    ? await quickWebLookup(lookupQuery)
    : "";
  // Fresh live control map + learned skills for the front app.
  await refreshUiMap();
  const extraSystem = [
    memoryStore?.formatPromptContext({
      config,
      provider: provider(),
      model: info?.model,
      includeRecentChat: false,
    }),
    playbookForWindow(activeWindowTitle()),
    designIntent(last?.content || "").action === "search"
      ? `Design search: type exactly "${designIntent(last.content).query}" into the design app's search box and open only a matching template. Never blind-click the first item.`
      : "",
    universalContext(),
    // Built-in Knowledge Pack: only the skill files matching this
    // question (Python/ML, APIs, Windows UI, JoJo's Blocks) load.
    last?.role === "user" ? loadRelevantKnowledge(last.content) : "",
    webSummary
      ? `Live web summary for "${lookupQuery}": ${webSummary}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const reply = await chatBackend.chat(
    clean,
    info,
    (text) => event.sender.send("chat-chunk", text),
    fetch,
    extraSystem,
  );
  return saveTurn(reply);
});
ipcMain.handle("chatHistory", () =>
  memoryStore ? memoryStore.getChatHistory() : [],
);
ipcMain.handle("clearChatHistory", () => {
  memoryStore?.clearChatHistory();
  return true;
});
setupHandler("clearMemory", () => {
  memoryStore?.clearMemory();
  return settings();
});
setupHandler("localModels", (_, id) => discover(id));
setupHandler("localSetup", () => localSetup());
setupHandler("localGuide", () =>
  shell.openExternal(
    "https://github.com/JojoBlock/TATA/blob/main/docs/local.md",
  ),
);
setupHandler("getKey", (_, id) => {
  if (id === "vercel")
    return shell.openExternal(
      "https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys&title=AI+Gateway+API+Keys",
    );
  if (id === "deepseek")
    return shell.openExternal("https://platform.deepseek.com/api_keys");
  if (id === "gemini")
    return shell.openExternal("https://aistudio.google.com/apikey");
  if (id === "routerlive" || id === "openrouter")
    return shell.openExternal("https://openrouter.ai/settings/keys");
  if (id === "api")
    return shell.openExternal("https://platform.openai.com/api-keys");
});
setupHandler("resetAllowedActions", () => {
  const next = { ...config, allowedActions: {} };
  writeConfig(next);
  config = next;
  return settings();
});
setupHandler("setAgentMode", (_, mode) => {
  if (!["drive", "guide", "dry-run"].includes(mode)) return agentMode();
  config = { ...config, agentMode: mode };
  writeConfig(config);
  status(
    mode === "drive"
      ? "Drive mode — Punch khud karega, risky par puchega."
      : mode === "guide"
        ? "Guide mode — Punch sirf steps batayega."
        : "Dry-run mode — kuch chalega nahi, sirf preview.",
  );
  return agentMode();
});
setupHandler("runDoctor", async () => {
  // Key is read only to test it; doctor never returns its value.
  const key =
    readKey("gemini", config, safeStorage, providerEnv) ||
    readKey("routerlive", config, safeStorage, providerEnv) ||
    "";
  return runDoctor({ apiKey: key });
});
setupHandler("copyReport", async () => {
  // One-tap masked report for Pluto: version, doctor, mic, live
  // browser, last commands. Key value and screen never included;
  // buildReport scrubs every line. Copy-paste only, no upload.
  const key =
    readKey("gemini", config, safeStorage, providerEnv) ||
    readKey("routerlive", config, safeStorage, providerEnv) ||
    "";
  let doctor = [];
  try {
    doctor = await runDoctor({ apiKey: key });
  } catch {}
  const report = buildReport({
    version: app.getVersion(),
    platform: process.platform,
    osRelease: require("node:os").release(),
    mode: agentMode(),
    mic: { on: !!voice, reconnects: micReconnectAttempts },
    browser:
      browserFromTitle(activeWindowTitle()) || requestedBrowser || "",
    doctor,
    requests: requestCapture?.recent(10) || [],
  });
  clipboard.writeText(report);
  return { ok: true, lines: report.split("\n").length };
});
setupHandler("setAutoListen", (_, enabled) => {
  const next = { ...config, autoListen: !!enabled };
  writeConfig(next);
  config = next;
  return !!config.autoListen;
});
setupHandler("save", (_, prefs) => {
  const next = saveConfig(config, prefs, safeStorage, providerEnv);
  if (prefs.provider === "openrouter") {
    const entry = routerList?.find((m) => m.id === prefs.model);
    next.routerAudio = entry?.audio ?? prefs.model === defaults.openrouter;
    if (!next.routerAudio) next.autoListen = false;
  }
  writeConfig(next);
  config = next;
  stop();
  return settings();
});
ipcMain.on("resize", (event, height, settings) => {
  if (
    !bar ||
    bar.isDestroyed() ||
    event.sender !== bar.webContents ||
    !Number.isFinite(height) ||
    typeof settings !== "boolean"
  )
    return;
  showingSettings = settings;
  // Inline chat / Settings open: capture must not blink the bar away.
  if (visibility) visibility.hold = settings;
  position(height);
});
ipcMain.on("stop", () => stop());
ipcMain.on("quit", (event) => {
  if (event.sender === bar?.webContents) {
    quitting = true;
    app.quit();
  }
});
ipcMain.on("hide", () => {
  if (!voice) stop();
  if (bar && !bar.isDestroyed()) bar.hide();
});
ipcMain.on("audio", (_, bytes) => {
  if (voice && !reviewing()) live?.audio(bytes);
});
ipcMain.handle("voice", async (_, automatic = false) => {
  if (waylandOnly) throw Error(tr(localOnlyMessage));
  const requested = epoch;
  if (
    (["studio", "ollama", "vercel", "deepseek", "custom"].includes(
      provider(),
    ) ||
      (provider() === "chatgpt" && config.localVoice)) &&
    !whisperLanguage(config.language)
  )
    throw Error(
      "Whisper cannot transcribe this language. Use text or change your connection or language.",
    );
  if (provider() === "api" && !apiKey())
    throw Error("Add an OpenAI API key in Settings first.");
  if (mac)
    await requestMicrophone(
      systemPreferences,
      automatic ? null : openMicrophone,
    );
  if (requested !== epoch) return;
  let client;
  try {
    client = connect();
  } catch (e) {
    if (provider() === "chatgpt") ui("reconnect");
    throw e;
  }
  if (requested !== epoch) return;
  if (!client.speech?.recognize) numbers.clear();
  if (client.voiceReady) {
    watchEscape();
    ui("busy", true);
    status(
      provider() === "chatgpt" && !config.localVoice
        ? tr("Connecting to ChatGPT…")
        : liveModels[provider()]
          ? tr("Connecting to Gemini Live…")
          : provider() === "openrouter"
            ? tr("Preparing OpenRouter…")
            : provider() === "minicpm"
              ? tr("Loading MiniCPM Live…")
              : tr("Checking local Whisper…"),
    );
    try {
      await withConnectTimeout(client.voiceReady(), {
        onTick: (elapsed) => status(connectingStatus(elapsed)),
      });
    } catch (e) {
      // No endless "Connecting…": clean status, chat stays alive.
      ui("busy", false);
      status(e.message);
      try { client.close?.(); } catch {}
      if (live === client) live = null;
      throw e;
    }
  }
  if (requested !== epoch) return;
  try {
    await release();
  } catch (e) {
    // Stop closes the GNOME session that release() was waiting for.
    if (requested === epoch) throw e;
  }
  if (requested !== epoch) return;
  voice = true;
  clearTimeout(idleTimer); // no auto-off while mic is on
  if (!automatic && !config.autoListen) {
    config = { ...config, autoListen: true };
    if (configPath)
      writeConfig(config);
  }
  updateTrayMenu();
  ui("busy", false);
  tray.setToolTip(listeningTip());
  watchEscape();
  status(tr("Listening…"));
  return { capture: !compositor, rate: client.rate || 24000 };
});
// Prepare the local CLI during typing. No microphone, frames or prompt are sent.
ipcMain.on("warm", () => {
  if (
    waylandOnly ||
    !configured() ||
    provider() !== "chatgpt" ||
    live ||
    busy ||
    voice
  )
    return;
  try {
    const candidate = connect();
    const report = candidate.error;
    candidate.error = (message) => {
      if (busy || voice) report(message);
      else if (live === candidate) {
        live = null;
        if (
          /Sign in with ChatGPT|available ChatGPT vision model|Codex CLI/.test(
            message,
          )
        )
          ui("reconnect");
      }
    };
    idleTimer = setTimeout(() => {
      if (live === candidate) {
        candidate.close();
        live = null;
      }
    }, AUTO_OFF_MS); // auto-off idle live session
  } catch (e) {
    if (/Codex CLI/.test(e.message)) ui("reconnect");
  }
});
function runWorkflow(input, voice) {
  shortcuts.reset();
  numbers.clear();
  return workflow(input, {
    directory: app.getPath("userData"),
    voice,
    guard,
    run: (steps, resolveStep) => {
      // The bar can retain focus on Windows when no other window is open.
      // Pure labels use the same validated path as a direct overlay command.
      // Even one non-label step requires takeover checks from the start.
      if (steps.every((step) => step.action === "label")) return act(steps);
      return runBatch(steps, false, resolveStep);
    },
  }).catch((error) => error.message);
}
// Only direct bar submissions can run these commands. Never fall through
// to model requests, numbered controls or the normal desktop driver.
async function waylandCommand(event, input) {
  if (!bar?.isFocused() || event.sender !== bar.webContents) return;
  const step = shortcuts.match(input, config.language);
  if (!["scroll", "copy_region", "open", "label"].includes(step?.action))
    return status(tr(localOnlyMessage));
  cancel();
  const token = epoch;
  busy = true;
  ui("busy", true);
  try {
    validate([step]);
    if (step.action === "open" || step.action === "label") {
      bar.hide();
      if (step.action === "open") await openProgram(step.text);
      else mark(step);
    } else {
      if (previous?.error) throw previous.error;
      if (!previous) throw Error("Focus a window before opening Punch.");
      await wayland.send(step, previous, guard.signal, () => {
        if (!bar.isFocused() || !previous)
          throw Error("Paused · The target changed. Ask again.");
        bar.hide();
      });
    }
    if (token !== epoch) return;
    shortcuts.completed(step);
    finish(tr(step.action === "copy_region" ? "Screenshot copied" : "Done"));
  } catch (e) {
    if (token === epoch) {
      if (isPausedError(e.message)) pauseAction(tr(e.message));
      else stop(tr(e.message));
    }
  }
}
async function waitInputRelease(token) {
  const origin = screen.getCursorScreenPoint();
  const window = driver.active?.();
  await driver.waitForEnterRelease({
    signal: guard.signal,
    interrupted: () =>
      token !== epoch ||
      bar?.isDestroyed() ||
      bar?.isFocused() ||
      !window ||
      driver.active?.() !== window ||
      movedDuringAction(
        config.pointerMode,
        origin,
        screen.getCursorScreenPoint(),
      ),
  });
}
ipcMain.on("command", async (event, input) => {
  if (!input.trim()) return;
  memoryStore?.learnFromText(input);
  const gated = wakeWord(input);
  if (!gated.trim()) {
    status(tr("Yes? Tell Punch what to do."));
    return;
  }
  input = gated;
  // "seekho: <tip>" teaches Punch a skill for the front app, offline.
  const taught = teachSkill(input);
  if (taught) {
    status(taught);
    return;
  }
  // "py: <code>" runs offline on the laptop's Python, no API/mic kill.
  const { pythonCodeFrom, runPython } = require("./python-bridge");
  const pyCode = pythonCodeFrom(input);
  if (pyCode) {
    const result = await runPython(pyCode);
    status(result.ok ? result.output : "Python error: " + result.output);
    return;
  }
  if (waylandOnly) return waylandCommand(event, input);
  const command = numberCommand(input, numbers.active);
  if (command === undefined) numbers.clear();
  const step =
    command === undefined
      ? shortcuts.match(input, config.language)
      : { action: "numbers", command };
  // Learn habits from every local command; local steps below never
  // require an API key or internet (only model requests do).
  if (step && step.action !== "numbers")
    habitML?.record(habitML.matchHinglish(input) || input);
  const routine = matchRoutineCommand(input);
  const target = !routine && !step && pointTarget(input, config.language);
  const saved = !routine && isWorkflow(input);
  if (!routine && !saved && !step && !configured() && !target) {
    ui("setup", input);
    return;
  }
  // Offline routines never need the API and must not kill the mic.
  if (!routine) {
    if (live) live.interrupt();
    else cancel();
  }
  watchEscape();
  clearTimeout(idleTimer);
  const token = epoch;
  busy = true;
  ui("busy", true);
  try {
    // Only grant a release window to Enter already held at submission.
    // A button submit or a later keypress must use the normal input guard.
    const enterHeld = driver.enterHeld?.();
    // Wayland has no local control map. Don't open GNOME's screen-sharing
    // dialog just to report that a number command has no matching control.
    if (command === undefined || !compositor) await release();
    if (token !== epoch) return;
    if (enterHeld) {
      await waitInputRelease(token);
      if (token !== epoch) return;
    }

    if (routine) {
      habitML?.record(input);
      const result = await routineRunner.execute(routine);
      if (token === epoch) finish(result || tr("Done"));
    } else if (saved) {
      await delay(35);
      if (token !== epoch) return;
      const { signal } = guard;
      const result = await runWorkflow(input, false);
      if (token === epoch && !signal.aborted) finish(result);
    } else if (step) {
      if (!["label", "open", "record"].includes(asSteps(step)[0]?.action))
        await delay(35);
      if (token !== epoch) return;
      const result =
        step.action === "numbers"
          ? await navigate(step.command)
          : await act(asSteps(step), true);
      if (token === epoch) {
        shortcuts.completed(step);
        finish(result || tr("Done"));
      }
    } else {
      if (target) {
        arm();
        status(tr("Looking…"));
      }
      if (await guard.point(input, config.language)) {
        if (token === epoch) finish(tr("Marked"));
        return;
      }
      if (token !== epoch) return;
      if (!configured()) {
        finish(tr("Couldn’t match a control in the active window."));
        ui("setup", input);
        return;
      }
      // Fresh UI map before the model acts; an existing session picks
      // it up on its next ask/reconnect via updated preferences.
      await refreshUiMap();
      if (token !== epoch) return;
      const client = connect();
      client.preferences = sessionPreferences();
      const request = client.ask(input);
      // Realtime starts its own epoch synchronously inside ask().
      const requestEpoch = epoch;
      await request.catch((e) => {
        if (requestEpoch !== epoch) return;
        if (isPausedError(e.message)) pauseAction(e.message);
        else if (isActionValidationError(e.message)) finish(FRIENDLY_ACTION_ERROR);
        else client.fail(e.message);
      });
    }
  } catch (e) {
    if (token !== epoch) return;
    // A bad action batch or a pause must never kill the microphone.
    if (isPausedError(e.message)) pauseAction(e.message);
    else if (isActionValidationError(e.message)) finish(FRIENDLY_ACTION_ERROR);
    else stop(e.message);
  }
});
function windowFor(file, options) {
  const win = new BrowserWindow({
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    show: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
    ...options,
  });
  win.setAlwaysOnTop(true, "floating");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, file + ".html"));
  return win;
}
function cleanup() {
  numbers.clear();
  guard.reset();
  epoch++;
  disarm();
  stopActiveWatch?.();
  stopActiveWatch = null;
  clearTimeout(idleTimer);
  clearTimeout(escapeTimer);
  clearTimeout(clearMarks);
  updates.schedule(false);
  driver.close?.();
  live?.close();
  live = null;
  auth?.close();
  auth = null;
}
if (relaunch) {
  app.relaunch({
    // An AppImage unmounts its own executable when it exits.
    execPath: process.env.APPIMAGE || process.execPath,
    args: [...process.argv.slice(1), "--ozone-platform=x11"],
  });
  app.exit();
} else if (
  !app.requestSingleInstanceLock({ waylandOnly }) ||
  process.argv.includes("--stop")
)
  app.quit();
else
  app.whenReady().then(() => {
    startedAtLogin = login.launchedAtLogin();
    locale = language(app.getPreferredSystemLanguages()[0] || app.getLocale());
    configPath = path.join(app.getPath("userData"), "preferences.json");
    memoryStore = createMemoryStore(app.getPath("userData"));
    skillLearner = createSkillLearner(app.getPath("userData"));
    habitML = createHabitML(app.getPath("userData"));
    reminderStore = createReminderStore(app.getPath("userData"));
    requestCapture = createRequestCapture(app.getPath("userData"));
    // Reminder ticker: due reminders pop a desktop notification and
    // show in the bar, even when Punch is sitting in the tray.
    setInterval(() => {
      for (const item of reminderStore?.due() || []) {
        const ring = item.channel === "ring";
        status((ring ? "📞 Ring reminder: " : "💬 Reminder: ") + item.text);
        try {
          new Notification({
            title: ring ? "📞 Punch ring reminder" : "🐵 Punch reminder",
            body: item.text,
            silent: !ring,
          }).show();
        } catch {}
      }
    }, 20000);
    routineRunner = createRoutineRunner({
      openExternal: (url) => shell.openExternal(url),
      openPath: (file) => shell.openPath(file),
      downloadsDir: app.getPath("downloads"),
      documentsDir: app.getPath("documents"),
      writeClipboard: (text) => clipboard.writeText(text),
      // Paste into the previously focused app; when Punch chat/bar has
      // focus, the text stays on the clipboard for a manual Ctrl+V.
      pasteText: async () => {
        if (punchWindowFocused()) return false;
        await driver.press("primary+v");
        return true;
      },
    });
    if (driver.gnome) {
      const file = path.join(app.getPath("userData"), "gnome-session");
      driver.portal.token = {
        load: () => {
          try {
            return fs.readFileSync(file, "utf8");
          } catch {
            return null;
          }
        },
        save: (token) => fs.writeFileSync(file, token, { mode: 0o600 }),
      };
      // GNOME has its own stop button. Stop listening too, not just sharing.
      driver.portal.ended = (message) => {
        if (busy || voice) stop(message);
      };
    }
    // Renames (Opensky -> TATA -> Punch) change Electron's userData folder,
    // which made a saved API key look deleted. Import the old preferences
    // once when Punch has none of its own yet.
    if (!fs.existsSync(configPath)) {
      const appData = path.dirname(app.getPath("userData"));
      for (const legacy of ["TATA", "tata", "Opensky", "opensky"]) {
        const legacyFile = path.join(appData, legacy, "preferences.json");
        const legacyConfig = readConfigFile(legacyFile);
        if (legacyConfig) {
          try {
            fs.mkdirSync(path.dirname(configPath), { recursive: true });
            fs.copyFileSync(legacyFile, configPath);
          } catch {}
          break;
        }
      }
    }
    {
      const saved =
        readConfigFile(configPath) || readConfigFile(configPath + ".bak");
      if (saved)
        config = waylandOnly ? { language: saved.language } : saved;
      else if (fs.existsSync(configPath))
        console.warn("Could not read preferences. Using defaults.");
    }
    session.defaultSession.setDisplayMediaRequestHandler(
      async (req, callback) => {
        if (waylandOnly || req.frame !== bar.webContents.mainFrame)
          return callback({});
        const token = epoch;
        const selected = driver.gnome && driver.portal.bounds;
        if (driver.gnome && !selected) return callback({});
        try {
          const sources = await desktopCapturer.getSources({
            types: ["screen"],
            thumbnailSize: { width: 0, height: 0 },
          });
          if (token !== epoch) return callback({});
          if (driver.gnome) {
            const source =
              selected === driver.portal.bounds &&
              portalSource(sources, screen.getAllDisplays(), selected);
            return callback(source ? { video: source } : {});
          }
          const video =
            sources.find((s) => s.display_id === String(primary().id)) ||
            (sources.length === 1 ? sources[0] : null);
          callback(video ? { video } : {});
        } catch {
          callback({});
        }
      },
    );
    // GNOME forgets skipTaskbar when a window hides, then announces that it
    // “is ready” each time it returns. A toolbar never gets that notification.
    const type = driver.gnome ? { type: "toolbar" } : {};
    overlay = windowFor("overlay", {
      focusable: false,
      ...type,
      ...primary().bounds,
    });
    overlay.setIgnoreMouseEvents(true);
    bar = windowFor("bar", {
      ...compact,
      ...(mac ? { type: "panel" } : type),
    });
    visibility = new Visibility(bar);
    if (waylandOnly)
      bar.on("blur", () => {
        previous = undefined;
      });
    bar.setBounds(layout.place(primary().workArea, null, compact.height));
    if (process.platform === "win32")
      stopActiveWatch = watchActiveWindow(bar, () => {
        previous = driver.active();
      });
    const toggle = () => {
      if (bar.isFocused()) {
        if (!voice) stop();
        bar.hide();
      } else show();
    };
    // XWayland only sees keys while one of its own windows has focus, so a
    // shortcut registered here would look set up and then do nothing.
    shortcut =
      driver.gnome || waylandOnly
        ? tr("Tray only")
        : globalShortcut.register("Control+Space", toggle)
          ? "Ctrl + Space"
          : globalShortcut.register("Alt+Space", toggle)
            ? "Alt + Space"
            : tr("Tray only");
    tray = new Tray(
      nativeImage
        .createFromPath(path.join(__dirname, "../assets/tray.png"))
        .resize({ width: 18, height: 18 }),
    );
    tray.setToolTip("Punch");
    updateTrayMenu();
    tray.on("click", show);
    // Ctrl+Shift+C opens Punch Chat from anywhere (best effort).
    if (!driver.gnome && !waylandOnly)
      globalShortcut.register("Control+Shift+C", () => openChat());
    if (!waylandOnly) updates.schedule(config.automaticUpdates !== false);
    // macOS activates the app on its first launch. That must not reveal a
    // login start; a later Dock click still opens the bar.
    app.on("activate", () => {
      if (!startedAtLogin || barReady) show();
    });
    app.on("second-instance", (_, argv, _cwd, data) => {
      if (argv.includes("--stop")) {
        stop();
        if (!bar.isDestroyed()) bar.hide();
      } else if (
        !argv.includes(LOGIN_FLAG) &&
        Boolean(data?.waylandOnly) === waylandOnly
      )
        show();
    });
    function displayChanged() {
      if (bar.isDestroyed()) return;
      if (busy || reviewing() || numbers.active || numberedEpoch === epoch)
        stop(tr("Display changed. Ask again."));
      position();
    }
    screen.on("display-metrics-changed", displayChanged);
    screen.on("display-removed", displayChanged);
    if (waylandOnly) screen.on("display-added", displayChanged);
    // A login launch waits in the tray; the shortcut and tray menu still work.
    bar.on("close", (e) => {
      if (!quitting) {
        e.preventDefault();
        bar.hide();
      }
    });
    bar.once("ready-to-show", () => {
      barReady = true;
      if (!startedAtLogin) show();
    });
    bar.on("closed", () => {
      cleanup();
      app.quit();
    });
  });
app.on("will-quit", () => {
  cleanup();
  globalShortcut.unregisterAll();
});

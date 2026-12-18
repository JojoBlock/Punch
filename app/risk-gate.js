// Freefall-style risk gate: safe actions run without nagging
// "Allow once" prompts; only genuinely risky actions ask first.
// Numbered badge selections still always ask (handled in Guard).
const RISKY_KEYWORDS =
  /\b(send|submit|delete|remove|trash|erase|uninstall|pay|buy|purchase|checkout|transfer|bank|password|passcode|otp|pin|confirm order|publish|post now)\b/i;

function isRiskyStep(step = {}, targetLabel = "") {
  const action = String(step.action || "").toLowerCase();
  const text = `${step.text || ""} ${targetLabel || ""}`;
  if (
    action === "press" &&
    /^(?:alt\+f4|ctrl\+shift\+delete)$/i.test(String(step.text || "").trim())
  )
    return true;
  if (action === "record" || action === "copy_region") return true;
  return RISKY_KEYWORDS.test(text);
}

// mode: drive (run, risky asks) | guide / dry-run (never execute,
// so nothing to ask). reviewMode keeps the user's Settings choice:
// "never" asks nothing, "clicks" asks clicks + risky, "all" is the
// risk gate itself (safe runs, risky asks).
function shouldAskUser(
  step,
  targetLabel,
  mode = "drive",
  allowedActions = {},
  reviewMode = "all",
) {
  if (mode === "guide" || mode === "dry-run") return false;
  if (reviewMode === "never") return false;
  if (isRiskyStep(step, targetLabel)) return true;
  const key = String(step?.action || "").includes("click")
    ? "click"
    : step?.action;
  if (key && allowedActions?.[key]) return false;
  if (reviewMode === "clicks")
    return String(step?.action || "").includes("click");
  return false;
}

// Double-Esc kill switch: two Esc presses inside the window fire.
class DoubleEscGuard {
  constructor(windowMs = 1000) {
    this.windowMs = windowMs;
    this.lastPressAt = 0;
  }
  trigger(now = Date.now()) {
    const fired = this.lastPressAt > 0 && now - this.lastPressAt <= this.windowMs;
    this.lastPressAt = fired ? 0 : now;
    return fired;
  }
  reset() {
    this.lastPressAt = 0;
  }
}
module.exports = { isRiskyStep, shouldAskUser, DoubleEscGuard, RISKY_KEYWORDS };

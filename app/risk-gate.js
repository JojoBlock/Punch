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
// OpenUltron-style risk tiers: low runs freely, medium asks when the
// user chose click-review, high always asks (even if the action type
// was "always allowed" before) so a remembered click can never send,
// delete or pay silently.
const MEDIUM_KEYWORDS =
  /\b(close|quit|exit|install|download|upload|attach|share|invite|archive|rename|move to|sign out|log out|logout)\b/i;
function riskTier(step = {}, targetLabel = "") {
  if (isRiskyStep(step, targetLabel)) return "high";
  const action = String(step.action || "").toLowerCase();
  const text = `${step.text || ""} ${targetLabel || ""}`;
  if (action === "offline" && /^close\b/i.test(String(step.text || "")))
    return "medium";
  if (MEDIUM_KEYWORDS.test(text)) return "medium";
  return "low";
}

// Step budget: one task may run at most 8 desktop steps, then Punch
// stops and reports instead of looping forever on a stuck screen.
const STEP_BUDGET = 8;
class StepBudget {
  constructor(limit = STEP_BUDGET) {
    this.limit = limit;
    this.used = 0;
  }
  consume() {
    this.used += 1;
    if (this.used > this.limit)
      throw Error(
        `Step budget khatam (${this.limit} steps). Screen check karke dobara bolo.`,
      );
    return this.used;
  }
  remaining() {
    return Math.max(0, this.limit - this.used);
  }
}

// Auto-off: an idle live session closes itself after 90s so the mic
// and screen share never stay open forgotten in the background.
const AUTO_OFF_MS = 90000;

function shouldAskUser(
  step,
  targetLabel,
  mode = "drive",
  allowedActions = {},
  reviewMode = "all",
) {
  if (mode === "guide" || mode === "dry-run") return false;
  if (reviewMode === "never") return false;
  if (riskTier(step, targetLabel) === "high") return true;
  const key = String(step?.action || "").includes("click")
    ? "click"
    : step?.action;
  if (key && allowedActions?.[key]) return false;
  if (reviewMode === "clicks")
    return (
      String(step?.action || "").includes("click") ||
      riskTier(step, targetLabel) === "medium"
    );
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
module.exports = {
  isRiskyStep,
  riskTier,
  StepBudget,
  STEP_BUDGET,
  AUTO_OFF_MS,
  shouldAskUser,
  DoubleEscGuard,
  RISKY_KEYWORDS,
};

const test = require("node:test");
const assert = require("node:assert/strict");
const { FrameRing } = require("../app/frame-ring");
const { isRiskyStep, shouldAskUser, DoubleEscGuard } = require("../app/risk-gate");
const { LineParser, isCommandBlock } = require("../app/line-parser");
const { runDoctor } = require("../app/doctor");
const { loadRelevantKnowledge } = require("../app/knowledge-loader");

test("frame ring keeps last 5 and dedupes unchanged", () => {
  const ring = new FrameRing(5);
  for (let i = 0; i < 7; i++) ring.push("frame-" + i + "x".repeat(200));
  assert.equal(ring.frames.length, 5);
  assert.match(ring.latest().base64, /^frame-6/);
  ring.push(ring.latest().base64);
  assert.equal(ring.frames.length, 5);
});

test("frame change-gate skips unchanged, keepalive re-uploads", () => {
  const ring = new FrameRing();
  const a = "a".repeat(300);
  assert.equal(ring.shouldUpload(a), true);
  assert.equal(ring.shouldUpload(a), false);
  assert.equal(ring.shouldUpload("b".repeat(300)), true);
  assert.equal(ring.shouldUpload(""), false);
});

test("frame readOrFallback never empty when ring has a frame", async () => {
  const ring = new FrameRing();
  assert.equal(await ring.readOrFallback(async () => "fresh"), "fresh");
  assert.equal(await ring.readOrFallback(async () => ""), "fresh");
  ring.clear();
  assert.equal(await ring.readOrFallback(async () => ""), "");
});

test("risk gate: safe runs, risky asks, modes honoured", () => {
  assert.equal(isRiskyStep({ action: "click" }, "Save"), false);
  assert.equal(isRiskyStep({ action: "click" }, "Send"), true);
  assert.equal(isRiskyStep({ action: "click" }, "Delete account"), true);
  assert.equal(isRiskyStep({ action: "type", text: "my password is x" }), true);
  assert.equal(isRiskyStep({ action: "press", text: "alt+f4" }), true);
  assert.equal(shouldAskUser({ action: "click" }, "Save", "drive", {}, "all"), false);
  assert.equal(shouldAskUser({ action: "click" }, "Pay now", "drive", {}, "all"), true);
  assert.equal(shouldAskUser({ action: "click" }, "Pay now", "guide", {}, "all"), false);
  assert.equal(shouldAskUser({ action: "click" }, "Pay now", "dry-run", {}, "all"), false);
  assert.equal(shouldAskUser({ action: "click" }, "Pay now", "drive", {}, "never"), false);
  assert.equal(shouldAskUser({ action: "click" }, "Save", "drive", {}, "clicks"), true);
  assert.equal(shouldAskUser({ action: "click" }, "Save", "drive", { click: true }, "clicks"), false);
});

test("double-Esc fires only on second press inside window", () => {
  const g = new DoubleEscGuard(1000);
  assert.equal(g.trigger(10000), false);
  assert.equal(g.trigger(10500), true);
  assert.equal(g.trigger(12000), false);
  assert.equal(g.trigger(13500), false);
});

test("line parser streams finished lines only", () => {
  const p = new LineParser();
  assert.deepEqual(p.feed("click 500 5"), []);
  const steps = p.feed("00\ntype \"hello\"\nscroll down 300\npress enter\nopen chrome\n");
  assert.deepEqual(steps.map((s) => s.action), ["click", "type", "scroll", "press", "open"]);
  assert.equal(steps[0].x, 500);
  assert.equal(steps[2].dy, 300);
  assert.deepEqual(p.feed("wait"), []);
  assert.equal(p.flush()[0].action, "wait");
  assert.equal(isCommandBlock("click 1 2\npress enter"), true);
  assert.equal(isCommandBlock("hello dost, kya haal hai"), false);
  assert.equal(isCommandBlock("open chrome\nplease batao"), false);
});

test("doctor reports checks without leaking the key", async () => {
  const fetchFn = async (url) => ({
    ok: String(url).includes("generativelanguage"),
    status: String(url).includes("generativelanguage") ? 200 : 404,
  });
  const checks = await runDoctor({
    apiKey: "secret-key-value",
    platform: "win32",
    fetchFn,
    existsSync: () => true,
  });
  assert.ok(checks.length >= 4);
  assert.ok(!JSON.stringify(checks).includes("secret-key-value"));
  assert.equal(checks.find((c) => c.name === "Chrome").ok, true);
  assert.equal(checks.find((c) => c.name === "Gemini model").ok, true);
  const noKey = await runDoctor({ apiKey: "", fetchFn, existsSync: () => false });
  assert.equal(noKey.find((c) => c.name === "API key").ok, false);
});

test("coding-languages skill auto-loads for language questions", () => {
  const ctx = loadRelevantKnowledge("kotlin android app code likho");
  assert.match(ctx, /coding-languages\.md/);
});

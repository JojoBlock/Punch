const test = require("node:test");
const assert = require("node:assert/strict");
const {
  StatusGate,
  PendingVoiceQueue,
  isTransientSessionError,
  designIntent,
} = require("../app/session-guard");
const { playbookForWindow } = require("../app/playbooks");

test("status gate: loading spam collapses to once, one line only", () => {
  const gate = new StatusGate();
  assert.equal(gate.accept("Load ho raha hai…", 0), "Load ho raha hai…");
  assert.equal(gate.accept("Intezar karte hain…", 1000), null);
  assert.equal(gate.accept("Page khul raha hai…", 2000), null);
  assert.equal(gate.accept("Searching pizza menu…", 3000), "Searching pizza menu…");
  assert.equal(gate.accept("Searching pizza menu…", 4000), null);
  assert.equal(gate.accept("Done\nsecond line", 5000), "Done");
  assert.equal(gate.accept("", 6000), "");
});

test("transient screen/connection errors never kill the session", () => {
  for (const m of [
    "Paused · Screen frame not ready yet. Ask again.",
    "Gemini Live disconnected. Start again to reconnect.",
    "Gemini Live upload stalled. Check your connection.",
    "Gemini Live is temporarily unavailable. Try again shortly.",
    "Missing Gemini Live screen frame",
  ])
    assert.equal(isTransientSessionError(m), true, m);
  for (const m of [
    "Check your Gemini Live provider key.",
    "OpenRouter needs more credits.",
    "Gemini Live rate limit reached. Try again shortly.",
  ])
    assert.equal(isTransientSessionError(m), false, m);
});

test("pending voice queue keeps interrupted command for confirm", () => {
  const q = new PendingVoiceQueue();
  q.push("pizza menu design karna hai", 0);
  q.push("pizza menu design karna hai", 100); // dedupe
  assert.equal(q.size, 1);
  assert.deepEqual(q.take(1000), ["pizza menu design karna hai"]);
  assert.deepEqual(q.take(2000), []);
  q.push("purana command", 0);
  assert.deepEqual(q.take(10 * 60 * 1000), []); // expired
});

test("design intent: ask without type, exact search with topic", () => {
  assert.deepEqual(designIntent("canva me new design kholo"), { action: "ask" });
  assert.deepEqual(designIntent("create a design"), { action: "ask" });
  assert.deepEqual(
    designIntent("pizza menu design karna hai, new design template kholo"),
    { action: "search", query: "pizza menu" },
  );
  assert.deepEqual(designIntent("canva me logo banao"), {
    action: "search",
    query: "logo",
  });
  assert.deepEqual(designIntent("design system samjhao"), { action: "none" });
  assert.deepEqual(designIntent("chrome kholo"), { action: "none" });
});

test("canva playbook forbids blind first-item click", () => {
  const rule = playbookForWindow("Canva - Google Chrome");
  assert.match(rule, /NEVER blind-click/);
  assert.match(rule, /pizza menu/);
  assert.match(rule, /at most once/);
});

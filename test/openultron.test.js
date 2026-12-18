const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { scrubSecrets, scrubHistory } = require("../app/secret-scrub");
const {
  riskTier,
  StepBudget,
  STEP_BUDGET,
  AUTO_OFF_MS,
  shouldAskUser,
} = require("../app/risk-gate");
const { local, validate } = require("../app/commands");
const {
  parseReminder,
  createReminderStore,
} = require("../app/reminders");

test("secret scrubbing masks keys, passwords, otp and cards", () => {
  const dirty =
    "key AIzaSyD1234567890abcdefghijklmnopqrstuv password: hunter2 " +
    "otp=482913 card 4111 1111 1111 1111 Bearer abcdefghijklmnop";
  const clean = scrubSecrets(dirty);
  assert.ok(!clean.includes("AIza"));
  assert.ok(!clean.includes("hunter2"));
  assert.ok(!clean.includes("482913"));
  assert.ok(!clean.includes("4111"));
  assert.ok(!clean.includes("abcdefghijklmnop"));
  assert.equal(scrubSecrets("hello Aarif, chrome kholo"), "hello Aarif, chrome kholo");
  const [m] = scrubHistory([{ role: "user", content: "sk-1234567890abcdefghij" }]);
  assert.ok(!m.content.includes("sk-1234"));
});

test("risk tiers: low free, medium click-review, high always asks", () => {
  assert.equal(riskTier({ action: "click", text: "" }, "Search"), "low");
  assert.equal(riskTier({ action: "click", text: "" }, "Close tab"), "medium");
  assert.equal(riskTier({ action: "offline", text: "close chrome" }), "medium");
  assert.equal(riskTier({ action: "click", text: "" }, "Send"), "high");
  assert.equal(riskTier({ action: "click", text: "" }, "Delete file"), "high");
  // High asks even when clicks were always-allowed before.
  assert.equal(
    shouldAskUser({ action: "click" }, "Send", "drive", { click: true }, "all"),
    true,
  );
  assert.equal(
    shouldAskUser({ action: "click" }, "Search", "drive", {}, "all"),
    false,
  );
  assert.equal(
    shouldAskUser({ action: "click" }, "Close", "drive", {}, "clicks"),
    true,
  );
});

test("step budget stops after 8 steps; auto-off is 90s", () => {
  const budget = new StepBudget();
  for (let i = 0; i < STEP_BUDGET; i++) budget.consume();
  assert.equal(budget.remaining(), 0);
  assert.throws(() => budget.consume(), /Step budget/);
  assert.equal(AUTO_OFF_MS, 90000);
});

test("instant commands parse locally and validate", () => {
  assert.deepEqual(local("time kya hai"), { action: "offline", text: "time" });
  assert.deepEqual(local("volume 50"), { action: "offline", text: "volume 50" });
  assert.deepEqual(local("awaz badhao"), { action: "offline", text: "volume up" });
  assert.deepEqual(local("brightness up"), {
    action: "offline",
    text: "brightness up",
  });
  assert.deepEqual(local("brightness 70"), {
    action: "offline",
    text: "brightness 70",
  });
  assert.deepEqual(local("screen lock karo"), { action: "offline", text: "lock" });
  for (const text of ["time", "lock", "volume 50", "brightness 70"])
    assert.equal(validate([{ action: "offline", text }])[0].text, text);
});

test("reminders parse, store, fire and clear", () => {
  assert.deepEqual(parseReminder("remind me in 10 minutes to drink water"), {
    delayMs: 600000,
    text: "drink water",
  });
  assert.deepEqual(parseReminder("10 minute baad yaad dilana paani peena"), {
    delayMs: 600000,
    text: "paani peena",
  });
  assert.equal(parseReminder("hello"), null);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "punch-rem-"));
  let now = 1000000;
  const store = createReminderStore(dir, () => now);
  store.add(60000, "paani peena");
  assert.equal(store.list().length, 1);
  assert.equal(store.due().length, 0);
  now += 61000;
  assert.equal(store.due()[0].text, "paani peena");
  assert.equal(store.list().length, 0);
  store.add(60000, "x");
  assert.equal(store.clear(), 1);
});

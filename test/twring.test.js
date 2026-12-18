const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createRequestCapture } = require("../app/request-capture");
const { triageReminder, createReminderStore } = require("../app/reminders");
const { loadRelevantKnowledge } = require("../app/knowledge-loader");

test("request capture writes scrubbed JSONL and reads recent", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "punch-req-"));
  const cap = createRequestCapture(dir);
  cap.capture({ source: "chat", text: "call karo, password: hunter2" });
  cap.capture({ source: "approval", kind: "click", text: "Send", outcome: "timeout" });
  const rows = cap.recent(10);
  assert.equal(rows.length, 2);
  assert.ok(!rows[0].text.includes("hunter2"));
  assert.equal(rows[1].outcome, "timeout");
  assert.ok(fs.existsSync(path.join(dir, "requests.jsonl")));
});

test("message vs ring triage", () => {
  assert.equal(triageReminder("paani peena"), "message");
  assert.equal(triageReminder("Joshua ko call karna"), "ring");
  assert.equal(triageReminder("urgent payment check"), "ring");
  assert.equal(triageReminder("message karna call ke baare me"), "message");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "punch-rem-"));
  const store = createReminderStore(dir);
  assert.equal(store.add(60000, "mummy ko phone karna").channel, "ring");
  assert.equal(store.add(60000, "paani peena").channel, "message");
});

test("call craft knowledge auto-loads", () => {
  const ctx = loadRelevantKnowledge("phone call callback caller");
  assert.ok(ctx.includes("call-craft"));
});

test("approval timeout constant exists and review never auto-yes", () => {
  const src = fs.readFileSync(path.join(__dirname, "../app/controls/review.js"), "utf8");
  assert.ok(src.includes("APPROVAL_TIMEOUT_MS"));
  assert.ok(src.includes('finish(false, false, "timeout")'));
  assert.ok(!/setTimeout\(\(\) => finish\(true/.test(src));
});

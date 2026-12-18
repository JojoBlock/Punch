const test = require("node:test");
const assert = require("node:assert/strict");
const { buildReport, MAX_LINES } = require("../app/report");

test("report has version, mic, browser, doctor and last commands", () => {
  const report = buildReport({
    version: "0.9.3",
    platform: "win32",
    osRelease: "10.0.26100",
    mode: "drive",
    mic: { on: true, reconnects: 2 },
    browser: "brave",
    doctor: [
      { name: "Chrome", ok: true, detail: "Found" },
      { name: "API key", ok: true, detail: "Saved (hidden for safety)" },
    ],
    requests: [{ source: "voice", text: "search kro live news" }],
    now: new Date("2026-12-18T09:30:00Z"),
  });
  assert.match(report, /Version: 0\.9\.3/);
  assert.match(report, /Mic: on, reconnects: 2/);
  assert.match(report, /Live browser: brave/);
  assert.match(report, /OK Chrome: Found/);
  assert.match(report, /search kro live news/);
});

test("fake password and API key in log come out masked", () => {
  const fakeKey = "AIza" + "Ab3dEf6h".repeat(4);
  const report = buildReport({
    version: "0.9.3",
    requests: [
      { source: "chat", text: `mera password: hunter2secret aur key ${fakeKey}` },
      { source: "chat", text: "otp: 482913 card 4111 1111 1111 1111" },
    ],
    doctor: [{ name: "API key", ok: true, detail: "Saved (hidden for safety)" }],
  });
  assert.ok(!report.includes("hunter2secret"), "password leaked");
  assert.ok(!report.includes(fakeKey), "api key leaked");
  assert.ok(!report.includes("482913"), "otp leaked");
  assert.ok(!report.includes("4111"), "card leaked");
  assert.match(report, /hidden/);
});

test("report stays under the line cap even with many commands", () => {
  const requests = Array.from({ length: 50 }, (_, i) => ({
    source: "chat",
    text: `command number ${i} ` + "x".repeat(300),
    outcome: "done",
  }));
  const report = buildReport({ version: "0.9.3", requests });
  assert.ok(report.split("\n").length <= MAX_LINES);
  assert.ok(!report.includes("command number 0 "), "only last 10 kept");
});

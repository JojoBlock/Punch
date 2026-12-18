const test = require("node:test");
const assert = require("node:assert/strict");
const {
  isSecretFileRef,
  secretStepBlock,
  isProfilePickerTitle,
  profileIntent,
  profileAvatarPoint,
  ProfileSearchQueue,
  connectingStatus,
  withConnectTimeout,
  CONNECT_TIMEOUT_MS,
} = require("../app/video-guard");
const { local } = require("../app/commands");

test("secret files are recognised, ordinary files are not", () => {
  assert.equal(isSecretFileRef("google api txt"), true);
  assert.equal(isSecretFileRef("open google api.txt"), true);
  assert.equal(isSecretFileRef("my api key file"), true);
  assert.equal(isSecretFileRef(".env"), true);
  assert.equal(isSecretFileRef("credentials.json"), true);
  assert.equal(isSecretFileRef("open brave"), false);
  assert.equal(isSecretFileRef("pizza menu design"), false);
});

test("secret steps blocked, closing an open secret file allowed", () => {
  assert.equal(
    secretStepBlock([{ action: "open", text: "google api txt" }]),
    true,
  );
  assert.equal(
    secretStepBlock([{ action: "click", x: 100, y: 100 }], "google api.txt - Notepad"),
    true,
  );
  assert.equal(
    secretStepBlock([{ action: "offline", text: "close notepad" }], "google api.txt"),
    false,
  );
  assert.equal(
    secretStepBlock([{ action: "open", text: "brave" }], "Desktop"),
    false,
  );
  // Local command path refuses before any app finder runs.
  assert.deepEqual(local("open google api txt", "en", "win32"), {
    action: "offline",
    text: "secret-block",
  });
});

test("profile intent keeps browser, profile and exact search", () => {
  assert.deepEqual(
    profileIntent("brave kholo jojos blocks profile me search kro live news"),
    { action: "profile", browser: "brave", profile: "Jojos Blocks", query: "live news" },
  );
  assert.equal(profileIntent("hello").action, "none");
  assert.equal(isProfilePickerTitle("Who's using Brave?"), true);
  assert.equal(isProfilePickerTitle("Live news - Brave"), false);
});

test("avatar point is below the name, rename state detected", () => {
  const map = [
    "Button|jojo gemini ai|300,400|180x220",
    "Button|Jojos Blocks|520,400|180x220",
    "Button|Person 1|740,400|180x220",
  ].join("\n");
  const point = profileAvatarPoint(map, "Jojos Blocks");
  assert.equal(point.x, 520);
  assert.ok(point.y > 400, "clicks avatar below name text, not rename");
  assert.equal(point.renaming, false);
  const renameMap = "Edit|Jojos Blocks|520,330|160x30";
  assert.equal(profileAvatarPoint(renameMap).renaming, true);
  assert.equal(profileAvatarPoint(map, "Nope"), null);
});

test("search waits for profile, then runs once", () => {
  const queue = new ProfileSearchQueue();
  queue.arm("live news", "brave", 1000);
  assert.equal(queue.ready("Who's using Brave?", 2000), null);
  assert.deepEqual(queue.ready("New Tab - Brave", 3000), {
    query: "live news",
    browser: "brave",
    at: 1000,
  });
  assert.equal(queue.ready("New Tab - Brave", 4000), null);
});

test("connecting reports progress and times out cleanly", async () => {
  assert.match(connectingStatus(6000), /Jud raha/);
  assert.match(connectingStatus(CONNECT_TIMEOUT_MS), /nahi ho paya/);
  await assert.rejects(
    withConnectTimeout(new Promise(() => {}), { ms: 30, tickMs: 10 }),
    /nahi ho paya|Connection/,
  );
  assert.equal(await withConnectTimeout(Promise.resolve("ok"), { ms: 1000 }), "ok");
});

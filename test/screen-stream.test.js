const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

// gemini.js needs the ws package, absent in some test VMs.
const originalLoad = Module._load;
Module._load = function (request, ...args) {
  if (request === "ws") return class {};
  return originalLoad.call(this, request, ...args);
};
const { ScreenStream } = require("../app/gemini");
const { isPausedError } = require("../app/commands");
Module._load = originalLoad;

const jpeg = "data:image/jpeg;base64,AAA";

test("empty inline capture uses the local fallback frame", async () => {
  const stream = new ScreenStream(
    async () => "",
    () => {},
    () => {},
    async () => jpeg,
  );
  assert.equal(await stream.update(true), "AAA");
  stream.close();
});

test("last valid frame is kept when later captures come back empty", async () => {
  let calls = 0;
  const stream = new ScreenStream(
    async () => (++calls === 1 ? jpeg : ""),
    () => {},
    () => {},
  );
  assert.equal(await stream.update(true), "AAA");
  assert.equal(await stream.update(true), "AAA");
  stream.close();
});

test("no frame ever pauses the turn instead of killing voice", async () => {
  const stream = new ScreenStream(
    async () => "",
    () => {},
    () => {},
  );
  await assert.rejects(stream.update(true), /Paused · Screen frame not ready/);
  stream.close();
  assert.equal(isPausedError("Missing Gemini Live screen frame."), true);
  assert.equal(
    isPausedError("Paused · Screen frame not ready yet. Ask again."),
    true,
  );
});

test("unchanged background frame is sent only once", async () => {
  let sent = 0;
  const stream = new ScreenStream(
    async () => jpeg,
    () => sent++,
    () => {},
  );
  stream.continuous = true;
  await stream.update();
  await stream.update();
  stream.close();
  assert.equal(sent, 1);
});

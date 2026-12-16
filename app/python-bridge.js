// Offline Python bridge: run code on the user's own laptop Python
// (3.14 on Aarif's Windows machine) with no API key and no internet.
// Triggered from chat with "py: <python code>" — handy for math,
// data/file automation and ML/DL scripts the user already has.
const { execFile } = require("child_process");

function pythonCommand() {
  // Windows installs register "python" (and the "py" launcher);
  // macOS/Linux usually only have python3.
  return process.platform === "win32" ? "python" : "python3";
}

function runPython(code, timeoutMs = 15000) {
  return new Promise((resolve) => {
    execFile(
      pythonCommand(),
      ["-c", String(code || "")],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          const detail = (stderr || err.message || "").trim();
          resolve({
            ok: false,
            output:
              err.code === "ENOENT"
                ? "Python is laptop par nahi mila. python.org se install karo, fir py: chalega."
                : detail || "Python code fail ho gaya.",
          });
        } else {
          resolve({ ok: true, output: (stdout || "").trim() || "(no output)" });
        }
      },
    );
  });
}

// "py: print(2+2)" -> "print(2+2)"; anything else -> null.
function pythonCodeFrom(text) {
  const match = /^\s*py:\s*([\s\S]+)$/i.exec(String(text || ""));
  return match ? match[1].trim() : null;
}

module.exports = { runPython, pythonCodeFrom, pythonCommand };

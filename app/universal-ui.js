// Universal UI Brain: read the live clickable controls (name + exact
// center coordinates) of whatever Windows app/site is in front via
// UI Automation, and remember per-app skills Aarif teaches Punch.
// No API key, no internet: PowerShell + UIAutomation on his laptop.
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

// Focused element -> its top window -> up to 45 enabled, on-screen
// buttons/menus/tabs/links/inputs with names and center points.
const PS_UIA_SCRIPT = `
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::FocusedElement
if ($null -eq $root) { exit 0 }
$walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
$win = $root
while ($null -ne $win) {
  $parent = $walker.GetParent($win)
  if ($null -eq $parent -or $parent -eq [System.Windows.Automation.AutomationElement]::RootElement) { break }
  $win = $parent
}
if ($null -eq $win) { $win = $root }
$cond = [System.Windows.Automation.Condition]::TrueCondition
$items = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)
$out = @()
foreach ($el in $items) {
  if ($out.Count -ge 45) { break }
  $c = $el.Current
  if ($c.IsOffscreen -or -not $c.IsEnabled) { continue }
  $type = $c.ControlType.ProgrammaticName -replace '^ControlType\\.', ''
  if ($type -notin @('Button','MenuItem','TabItem','Hyperlink','Edit','CheckBox','ComboBox','ListItem')) { continue }
  $name = ($c.Name -replace '[\\r\\n|]+', ' ').Trim()
  if (-not $name) { continue }
  if ($name.Length -gt 80) { $name = $name.Substring(0, 80) }
  $r = $c.BoundingRectangle
  if ($r.Width -le 2 -or $r.Height -le 2) { continue }
  $cx = [int]($r.X + $r.Width / 2)
  $cy = [int]($r.Y + $r.Height / 2)
  $out += "$type|$name|$cx,$cy|$([int]$r.Width)x$([int]$r.Height)"
}
$out -join "\`n"
`;

// "Button|Templates|120,340" lines, or "" anywhere but Windows /
// on any failure — callers treat "" as "no map, use the screenshot".
function getActiveUiMap(timeoutMs = 2500) {
  if (process.platform !== "win32") return Promise.resolve("");
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-Command", PS_UIA_SCRIPT],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 256 * 1024 },
      (err, stdout) => {
        if (err || !stdout) return resolve("");
        resolve(
          stdout
            .trim()
            .split(/\r?\n/)
            .filter((line) => /^[^|]+\|[^|]+\|-?\d+,-?\d+(?:\|\d+x\d+)?$/.test(line))
            .slice(0, 45)
            .join("\n")
            .slice(0, 4000),
        );
      },
    );
  });
}

// "Untitled design - Canva" -> "canva"; "Inbox - Gmail" -> "gmail".
function deriveAppKey(windowTitle = "") {
  const parts = String(windowTitle || "")
    .split(/\s+[-|–—]\s+/)
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  const key = (parts[parts.length - 1] || "")
    .replace(/[^a-z0-9 .+]/g, "")
    .trim()
    .slice(0, 40);
  return key && key !== "punch" ? key : "";
}

// Explicit teaching only: "seekho: <tip>", "yaad rakho: <tip>",
// "learn: <tip>" — never guess-learn from ordinary chat.
function parseSkillTeaching(text = "") {
  const match = String(text || "")
    .trim()
    .match(
      /^(?:punch[, ]*)?(?:seekho|seekh lo|yaad rakho|learn|remember this)\s*[:,-]\s*(.+)$/i,
    );
  const tip = match?.[1]?.trim().slice(0, 300);
  return tip || "";
}

// Self-learning memory: learned-skills.json in userData, max 10 tips
// per app, atomic write so a crash cannot corrupt it.
function createSkillLearner(userDataDir) {
  const file = path.join(userDataDir, "learned-skills.json");
  let skills = {};
  try {
    if (fs.existsSync(file)) {
      const saved = JSON.parse(fs.readFileSync(file, "utf8"));
      if (saved && typeof saved === "object") skills = saved;
    }
  } catch {}

  function learnAppSkill(appKey, tip) {
    const k = String(appKey || "").trim().toLowerCase().slice(0, 40);
    const t = String(tip || "").trim().slice(0, 300);
    if (!k || !t) return false;
    const list = Array.isArray(skills[k]) ? skills[k] : [];
    if (!list.includes(t)) {
      list.push(t);
      skills[k] = list.slice(-10);
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const tmp = file + ".tmp";
        fs.writeFileSync(tmp, JSON.stringify(skills, null, 2), {
          mode: 0o600,
        });
        fs.renameSync(tmp, file);
      } catch {
        return false;
      }
    }
    return true;
  }

  function getLearnedForWindow(windowTitle = "") {
    const t = String(windowTitle || "").toLowerCase();
    const matched = [];
    for (const [k, tips] of Object.entries(skills)) {
      if (!Array.isArray(tips)) continue;
      if (k === "general" || (k && t.includes(k))) matched.push(...tips);
    }
    return matched.slice(-12).join("\n");
  }

  return { learnAppSkill, getLearnedForWindow };
}

// One context block for the model: learned tips + live control map
// with exact click coordinates for the app in front right now.
function universalUiContext({ windowTitle = "", uiMap = "", learned = "" } = {}) {
  const lines = [];
  if (learned)
    lines.push(
      "Skills Aarif taught Punch for this app (follow them):\n" + learned,
    );
  if (uiMap)
    lines.push(
      `Live clickable controls in the front window${
        windowTitle ? ` "${windowTitle}"` : ""
      } (Type|Name|centerX,centerY|WxH). Click the exact center of the ` +
        "named control instead of guessing coordinates; if the target " +
        "is not listed or not visible, say so instead of clicking blindly:\n" +
        uiMap,
    );
  return lines.join("\n\n");
}

module.exports = {
  getActiveUiMap,
  createSkillLearner,
  deriveAppKey,
  parseSkillTeaching,
  universalUiContext,
};

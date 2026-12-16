// App Playbooks: crisp per-app UI rules. Only the rule for the app
// that is actually in front is sent to the model, so the prompt stays
// short and fast on slow internet, and Punch does not blind-click the
// wrong tab/email in Gmail, Canva or a browser.
const PLAYBOOKS = {
  gmail:
    "Gmail rules: Use '/' to search emails, 'u' or Alt+Left to go Back (never click Reload), and open emails only by matching exact sender + subject row text.",
  canva:
    "Canva rules: Wait for sidebars/templates to load before clicking. Prefer clear sidebar buttons (Templates, Elements, Text, Uploads) and avoid rapid double clicks.",
  chrome:
    "Browser rules: Stay in the requested browser (Chrome/Brave, never switch to Edge). Use Alt+Left for Back, Ctrl+L for URL bar, Ctrl+W to close an accidental extra tab.",
  brave:
    "Browser rules: Stay in Brave. Use Alt+Left for Back, Ctrl+L for URL bar, Ctrl+W to close accidental tabs.",
  facebook:
    "Facebook rules: Scroll gently and click exact post/create buttons; avoid external ad links.",
};

function playbookForWindow(windowTitle = "") {
  const t = String(windowTitle || "").toLowerCase();
  if (!t) return "";
  // Gmail/Canva/Facebook are sites inside a browser, so match them
  // before the browser name that also appears in the window title.
  for (const app of ["gmail", "canva", "facebook", "brave", "chrome"]) {
    if (t.includes(app)) return PLAYBOOKS[app];
  }
  return "";
}

module.exports = { playbookForWindow, PLAYBOOKS };

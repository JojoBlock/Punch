// App Playbooks: crisp per-app UI rules. Only the rule for the app
// that is actually in front is sent to the model, so the prompt stays
// short and fast on slow internet, and Punch does not blind-click the
// wrong tab/email in Gmail, Canva or a browser.
const PLAYBOOKS = {
  gmail:
    "Gmail rules: Use '/' to search emails, 'u' or Alt+Left to go Back (never click Reload), and open emails only by matching exact sender + subject row text.",
  canva:
    "Canva rules: NEVER blind-click the first item after 'Create a design' (that opened a blank Video Editor once). If the user did not name an exact design type, stop and ask which type (menu, poster, logo, thumbnail, presentation). If they named a topic like 'pizza menu', click Canva's search box, type that exact phrase, and open only a matching template. Wait silently for sidebars/templates to load (max 8-10s, say 'load ho raha hai' at most once), prefer clear sidebar buttons (Templates, Elements, Text, Uploads), avoid rapid double clicks.",
  chrome:
    "Browser rules: Stay in the requested browser (Chrome/Brave, never switch to Edge). Use Alt+Left for Back, Ctrl+L for URL bar, Ctrl+W to close an accidental extra tab. Profile picker: click the named profile's avatar/card body below the name, never the name text (rename), rename field or three-dot menu; Escape first if renaming.",
  brave:
    "Browser rules: Stay in Brave. Use Alt+Left for Back, Ctrl+L for URL bar, Ctrl+W to close accidental tabs. Profile picker ('Who's using Brave?'): choose the named profile (default Jojos Blocks) by clicking its round AVATAR/card body BELOW the name text — never the name text itself (that opens rename editing), never the rename field, never the three-dot menu. If a rename box is open, press Escape first, then click the avatar. After the profile opens, run any queued search in that same Brave profile.",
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

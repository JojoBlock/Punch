// Only restore a window we parked ourselves. User-initiated hides take priority.
class Visibility {
  constructor(win) {
    this.win = win;
    // Set while inline chat (or Settings) is open in the bar: capture
    // must never hide/blink the bar out from under the user then.
    this.hold = false;
  }
  get held() {
    return this.hold || this.win.isFocused();
  }
  park(point) {
    if (this.win.isDestroyed() || !this.win.isVisible() || this.held)
      return false;
    if (point) {
      const b = this.win.getBounds();
      if (
        point.x < b.x ||
        point.y < b.y ||
        point.x >= b.x + b.width ||
        point.y >= b.y + b.height
      )
        return false;
    }
    this.parked = true;
    this.win.hide();
    return true;
  }
  // Temporarily reveal a bar we hid for capture. Hide it again before
  // rechecking the target, unless the user has taken focus or inline
  // chat is open.
  review(visible) {
    if (!this.parked || this.win.isDestroyed()) return;
    if (visible) this.win.showInactive();
    else if (!this.held) this.win.hide();
  }
  restore() {
    if (!this.parked) return;
    this.parked = false;
    if (!this.win.isDestroyed() && !this.win.isVisible())
      this.win.showInactive();
  }
}

function watchActiveWindow(win, onActive, intervalMs = 200) {
  const timer = setInterval(() => {
    if (win.isDestroyed()) {
      clearInterval(timer);
      return;
    }
    if (!win.isFocused()) onActive();
  }, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

module.exports = { Visibility, watchActiveWindow };

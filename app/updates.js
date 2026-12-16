const { translate } = require("./i18n");
const repository = "JojoBlock/Punch";
const github = "https://github.com/" + repository + "/releases";
const catalog =
  "https://api.github.com/repos/" + repository + "/releases?per_page=30";
const day = 6 * 60 * 60 * 1000; // check every 6 hours
const retryDelay = 5 * 60 * 1000; // failed background check retries in 5 min, not 6 hours
const versionPattern = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
function newer(a, b) {
  const before = b.split(".").map(Number);
  const after = a.split(".").map(Number);
  for (let i = 0; i < 3; i++)
    if (after[i] !== before[i]) return after[i] > before[i];
  return false;
}

// The newest release can target just one OS. Never offer a prerelease,
// downgrade, differently named asset, or a URL supplied by the renderer.
function findUpdate(releases, current, platform, arch) {
  if (!Array.isArray(releases) || !versionPattern.test(current))
    throw Error("Unexpected release data.");
  let best;
  for (const release of releases) {
    if (
      !release ||
      typeof release !== "object" ||
      release.draft ||
      release.prerelease ||
      typeof release.tag_name !== "string" ||
      !release.tag_name.startsWith("v") ||
      !Array.isArray(release.assets)
    )
      continue;
    const version = release.tag_name.slice(1);
    if (
      !versionPattern.test(version) ||
      !newer(version, best?.version ?? current)
    )
      continue;
    const assets = new Set(
      release.assets
        .filter((a) => a?.state === "uploaded" && typeof a.name === "string")
        .map((a) => a.name),
    );
    const target = {
      darwin: ["mac-" + arch + ".zip", "latest-mac.yml"],
      win32: ["win-" + arch + "-Setup.exe", "latest.yml"],
      linux: [
        "linux-" + arch + ".AppImage",
        arch === "x64" ? "latest-linux.yml" : "latest-linux-" + arch + ".yml",
      ],
    }[platform];
    if (!target) continue;
    const prefix = "Punch-" + version + "-";
    const file = prefix + target[0];
    const manual =
      platform === "linux"
        ? prefix + "linux-" + arch + ".tar.gz"
        : platform === "darwin"
          ? prefix + "mac-" + arch + ".dmg"
          : file;
    if (!assets.has(file) && !assets.has(manual)) continue;
    best = {
      version,
      file,
      automatic: assets.has(file) && assets.has(target[1]),
    };
  }
  return best;
}

function verifyManifest(info, target) {
  if (
    info?.version !== target.version ||
    !Array.isArray(info.files) ||
    !info.files.some((f) => f?.url === target.file) ||
    info.files.some(
      (f) =>
        !f ||
        ![target.file, target.file.replace(/\.zip$/, ".dmg")].includes(f.url) ||
        typeof f.sha512 !== "string" ||
        !/^[a-zA-Z0-9+/]{86}==$/.test(f.sha512),
    )
  )
    throw Error("The update manifest does not match the release.");
}

class Updates {
  constructor({
    tr = (text, values) => translate("en", text, values),
    app,
    dialog,
    shell,
    Notification,
    busy,
    beforeRestart,
    request = fetch,
    platform = process.platform,
    arch = process.arch,
    progress = () => {},
    onReady = () => {},
    launchMs = 5000,
    retryMs = retryDelay,
    engine = () => require("electron-updater").autoUpdater,
  }) {
    Object.assign(this, {
      tr,
      app,
      dialog,
      shell,
      Notification,
      busy,
      beforeRestart,
      request,
      platform,
      arch,
      engine,
      progress,
      onReady,
      launchMs,
      retryMs,
    });
    this.current = app.getVersion();
  }
  schedule(enabled) {
    clearTimeout(this.launchTimer);
    clearTimeout(this.retryTimer);
    clearInterval(this.timer);
    this.enabled = !!enabled && this.app.isPackaged;
    if (!this.enabled) return;
    this.launchTimer = setTimeout(() => this.check(false), this.launchMs);
    this.timer = setInterval(() => this.check(false), day);
    this.launchTimer.unref();
    this.timer.unref();
  }
  scheduleRetry() {
    if (!this.enabled || this.ready) return;
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.check(false), this.retryMs);
    this.retryTimer.unref?.();
  }
  // Direct latest.yml check: one small file, no GitHub API rate limit.
  async latestYml() {
    const file = { win32: "latest.yml", darwin: "latest-mac.yml",
      linux: this.arch === "x64" ? "latest-linux.yml" : "latest-linux-" + this.arch + ".yml" }[this.platform];
    if (!file) return undefined;
    const r = await this.request(github + "/latest/download/" + file, {
      headers: { "User-Agent": "Punch-update-check" },
      signal: AbortSignal.timeout(30000),
    });
    if (!r.ok) throw Error("Cannot reach GitHub Releases.");
    const text = await r.text();
    const version = /^version:\s*(\S+)\s*$/m.exec(text)?.[1];
    const pathName = /^path:\s*(\S+)\s*$/m.exec(text)?.[1];
    if (!versionPattern.test(version || "") || !newer(version, this.current))
      return undefined;
    const expected = "Punch-" + version + "-" +
      { win32: "win-" + this.arch + "-Setup.exe", darwin: "mac-" + this.arch + ".zip",
        linux: "linux-" + this.arch + ".AppImage" }[this.platform];
    if (pathName !== expected) return undefined;
    return { version, file: expected, automatic: true };
  }
  async latest() {
    try { const direct = await this.latestYml(); if (direct) return direct; }
    catch { /* fall back to catalog below */ }
    const response = await this.request(catalog, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "Punch-update-check",
      },
      redirect: "error",
      signal: AbortSignal.timeout(30000), // slow connections need longer
    });
    if (!response.ok) throw Error("Cannot reach GitHub Releases.");
    return findUpdate(
      await response.json(),
      this.current,
      this.platform,
      this.arch,
    );
  }
  async confirm(message, detail, action) {
    const result = await this.dialog.showMessageBox({
      type: "info",
      title: this.tr("Punch updates"),
      message,
      detail,
      buttons: action ? [this.tr(action), this.tr("Later")] : [this.tr("OK")],
      defaultId: 0,
      cancelId: action ? 1 : 0,
    });
    return !!action && result.response === 0;
  }
  async check(manual = true) {
    if (this.checking) return;
    this.checking = true;
    if (manual) this.progress(this.tr("Checking for updates…"));
    try {
      const update = this.ready || (await this.latest());
      if (!update) {
        if (manual)
          await this.confirm(
            this.tr("Punch is up to date"),
            this.tr(
              "You’re running {version}. No newer compatible download is available.",
              { version: this.current },
            ),
          );
        return;
      }
      const available = this.tr("Punch {version} is available", {
        version: update.version,
      });
      if (!manual) {
        if (!this.enabled) return;
        if (this.ready) {
          this.onReady?.(this.ready.version);
          return;
        }
        const canInstall =
          this.app.isPackaged &&
          update.automatic &&
          (this.platform !== "linux" || !!process.env.APPIMAGE);
        if (!canInstall) {
          if (
            this.notified === update.version ||
            !this.Notification.isSupported()
          )
            return;
          const notice = new this.Notification({
            title: available,
            body: this.tr("Review the update or install it later from the tray."),
          });
          notice.on("click", () => this.check());
          notice.show();
          this.notified = update.version;
          return;
        }
        try {
          await this.download(update);
          this.ready = update;
          this.onReady?.(update.version);
        } catch {
          // Slow/unstable internet: retry soon, not at the 6-hour check.
          this.progress("");
          this.scheduleRetry();
        }
        return;
      }
      if (!this.ready) {
        const canInstall =
          this.app.isPackaged &&
          update.automatic &&
          (this.platform !== "linux" || !!process.env.APPIMAGE);
        const accept = await this.confirm(
          available,
          this.tr(
            canInstall
              ? "Current version {version}. Download the update now? You’ll choose when to restart."
              : "Current version {version}. Open the release page to update this installation manually.",
            { version: this.current },
          ),
          canInstall ? "Download update" : "View release",
        );
        if (!accept) return;
        if (!canInstall)
          return await this.shell.openExternal(
            github + "/tag/v" + update.version,
          );
        await this.download(update);
        this.ready = update;
      }
      if (this.busy())
        return await this.confirm(
          this.tr("Update downloaded"),
          this.tr(
            "Stop the current session, then choose Check for Updates again to restart.",
          ),
        );
      if (
        await this.confirm(
          this.tr("Punch {version} is ready", { version: update.version }),
          this.tr(
            "Restart to install the update. Your preferences will be preserved.",
          ),
          "Restart and install",
        )
      ) {
        // An updater error can clear the download while the dialog is open.
        if (this.ready !== update) return;
        if (this.busy())
          return await this.confirm(
            this.tr("A session is active"),
            this.tr("Stop the session before restarting."),
          );
        this.beforeRestart();
        this.updater.quitAndInstall();
      }
    } catch {
      if (manual) await this.failure();
      else this.scheduleRetry();
    } finally {
      this.checking = false;
      if (manual) this.progress("");
    }
  }
  installReady() {
    if (!this.ready || this.busy()) return false;
    this.beforeRestart();
    this.updater?.quitAndInstall();
    return true;
  }
  async failure() {
    if (
      await this.confirm(
        this.tr("Couldn’t complete the update"),
        this.tr("Check your connection or download a release from GitHub."),
        "View releases",
      )
    )
      await this.shell.openExternal(github);
  }
  async download(update) {
    if (!this.updater) {
      const engine = (this.updater = this.engine());
      engine.autoDownload = false;
      engine.autoInstallOnAppQuit = false;
      engine.allowDowngrade = false;
      engine.allowPrerelease = false;
      engine.disableDifferentialDownload = false; // differential: small updates on slow net
      engine.on("download-progress", (info) => {
        const percent = info?.percent;
        if (typeof percent !== "number" || !Number.isFinite(percent)) return;
        const clamped = Math.max(0, Math.min(100, Math.round(percent)));
        this.progress(
          this.tr("Downloading update · {percent}%", { percent: clamped }),
        );
      });
      // Squirrel can still reject the signature after quitAndInstall is called.
      engine.on("error", () => {
        if (this.ready) {
          this.ready = null;
          this.failure().catch(() => {});
        }
      });
    }
    const engine = this.updater;
    engine.setFeedURL({
      provider: "generic",
      url: github + "/download/v" + update.version + "/",
      useMultipleRangeRequest: false,
    });
    const check = await engine.checkForUpdates();
    if (!check?.isUpdateAvailable) throw Error("Update unavailable");
    verifyManifest(check.updateInfo, update);
    this.progress(
      this.tr("Downloading Punch {version}…", { version: update.version }),
    );
    await engine.downloadUpdate();
    this.progress("");
  }
}
module.exports = { findUpdate, verifyManifest, Updates };

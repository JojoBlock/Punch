// Freefall-inspired timestamped frame ring buffer + change-gate.
// Keeps the last few screen frames in RAM so a directly requested
// frame is never empty ("Missing Gemini Live screen frame"), and
// unchanged background frames skip upload on slow internet.
class FrameRing {
  constructor(maxSize = 5) {
    this.maxSize = Math.max(1, maxSize);
    this.frames = [];
    this.lastUploadedSig = "";
    this.lastUploadedAt = 0;
    // Open Skydive pattern: OCR result cache keyed by frame signature,
    // so the same screen is never OCR'd twice (~278ms -> ~0.09ms hit).
    this.ocrCache = new Map(); // sig -> OCR result
  }
  static signature(base64) {
    if (!base64 || typeof base64 !== "string") return "";
    const mid = Math.floor(base64.length / 2);
    return `${base64.length}:${base64.slice(0, 48)}:${base64.slice(mid, mid + 48)}:${base64.slice(-48)}`;
  }
  push(base64, meta = {}) {
    if (!base64 || typeof base64 !== "string") return false;
    const sig = FrameRing.signature(base64);
    const last = this.frames[this.frames.length - 1];
    if (last && last.sig === sig) {
      last.ts = Date.now();
      return true;
    }
    this.frames.push({ base64, sig, ts: Date.now(), ...meta });
    while (this.frames.length > this.maxSize) this.frames.shift();
    return true;
  }
  // Background frames: upload only when the screen changed, or as a
  // slow keepalive so the live session never starves.
  shouldUpload(base64, keepaliveMs = 4000) {
    const sig = FrameRing.signature(base64);
    if (!sig) return false;
    const now = Date.now();
    if (sig === this.lastUploadedSig && now - this.lastUploadedAt < keepaliveMs)
      return false;
    this.lastUploadedSig = sig;
    this.lastUploadedAt = now;
    return true;
  }
  latest() {
    return this.frames.length ? this.frames[this.frames.length - 1] : null;
  }
  // Requested frames must never come back empty while a session is
  // alive: newest ring frame first, then one fresh fallback capture.
  async readOrFallback(fallbackCaptureFn) {
    const hit = this.latest();
    if (hit) return hit.base64;
    if (typeof fallbackCaptureFn === "function") {
      const fresh = await fallbackCaptureFn().catch(() => "");
      if (fresh) {
        this.push(fresh, { source: "fallback" });
        return fresh;
      }
    }
    return "";
  }
  getCachedOcr(base64) {
    const sig = FrameRing.signature(base64);
    return sig ? this.ocrCache.get(sig) || null : null;
  }
  setCachedOcr(base64, ocrResult) {
    const sig = FrameRing.signature(base64);
    if (!sig || !ocrResult) return;
    this.ocrCache.set(sig, ocrResult);
    while (this.ocrCache.size > this.maxSize)
      this.ocrCache.delete(this.ocrCache.keys().next().value);
  }
  clear() {
    this.frames = [];
    this.lastUploadedSig = "";
    this.lastUploadedAt = 0;
    this.ocrCache.clear();
  }
}
module.exports = { FrameRing };

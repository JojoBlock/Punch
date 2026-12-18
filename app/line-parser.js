// Streaming one-command-per-line parser: each finished line becomes
// a desktop step immediately, without waiting for the full reply.
// Coordinates are 0-1000, matching the desktop tool.
class LineParser {
  constructor() {
    this.buffer = "";
  }
  feed(chunk) {
    this.buffer += String(chunk || "");
    const lines = this.buffer.split(/\r?\n/);
    this.buffer = lines.pop() || "";
    return lines.map((l) => this.parseLine(l)).filter(Boolean);
  }
  flush() {
    const last = this.parseLine(this.buffer);
    this.buffer = "";
    return last ? [last] : [];
  }
  parseLine(raw) {
    const line = String(raw || "").trim();
    if (!line || line.startsWith("#")) return null;
    let m;
    if ((m = line.match(/^click\s+(\d{1,4})\s+(\d{1,4})$/i)))
      return { action: "click", x: Number(m[1]), y: Number(m[2]), raw: line };
    if ((m = line.match(/^double_click\s+(\d{1,4})\s+(\d{1,4})$/i)))
      return { action: "double_click", x: Number(m[1]), y: Number(m[2]), raw: line };
    if ((m = line.match(/^right_click\s+(\d{1,4})\s+(\d{1,4})$/i)))
      return { action: "right_click", x: Number(m[1]), y: Number(m[2]), raw: line };
    if ((m = line.match(/^move\s+(\d{1,4})\s+(\d{1,4})$/i)))
      return { action: "move", x: Number(m[1]), y: Number(m[2]), raw: line };
    if ((m = line.match(/^type\s+"([^"]+)"$/i)))
      return { action: "type", text: m[1], raw: line };
    if ((m = line.match(/^press\s+([a-z0-9+_-]+)$/i)))
      return { action: "press", text: m[1], raw: line };
    if ((m = line.match(/^scroll\s+(up|down)(?:\s+(\d+))?$/i))) {
      const amount = Math.min(3000, Number(m[2] || 400));
      return { action: "scroll", dy: m[1].toLowerCase() === "down" ? amount : -amount, raw: line };
    }
    if ((m = line.match(/^open\s+(.+)$/i)))
      return { action: "open", text: m[1].trim(), raw: line };
    if ((m = line.match(/^find\s+"([^"]+)"$/i)))
      return { action: "offline", text: `find ${m[1]}`, raw: line };
    if (/^wait$/i.test(line)) return { action: "wait", raw: line };
    return null;
  }
}
// True only when every non-empty line is a command line, so ordinary
// chat prose is never mistaken for desktop actions.
function isCommandBlock(text) {
  const lines = String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return false;
  const parser = new LineParser();
  return lines.every((l) => parser.parseLine(l));
}
module.exports = { LineParser, isCommandBlock };

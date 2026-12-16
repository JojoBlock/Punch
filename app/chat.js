const $ = (id) => document.getElementById(id);
const messages = $("messages");
const input = $("input");
const history = [];
let busy = false;
let streamBubble = null;

function scroll() {
  messages.scrollTop = messages.scrollHeight;
}
function add(role, text) {
  $("empty")?.remove();
  const row = document.createElement("div");
  row.className = "row " + role;
  const avatar = document.createElement("div");
  avatar.className = "avatar";
  if (role === "punch") {
    const img = document.createElement("img");
    img.src = "../assets/icon.png";
    img.alt = "";
    avatar.append(img);
  } else avatar.textContent = "You";
  const wrap = document.createElement("div");
  const name = document.createElement("div");
  name.className = "name";
  name.textContent = role === "punch" ? "Punch" : "You";
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.textContent = text;
  wrap.append(name, bubble);
  row.append(avatar, wrap);
  messages.append(row);
  scroll();
  return bubble;
}
function typing() {
  const bubble = add("punch", "");
  bubble.classList.add("typing");
  bubble.innerHTML = "<i></i><i></i><i></i>";
  return bubble;
}
sky.on("chat-chunk", (text) => {
  if (!streamBubble) return;
  if (streamBubble.classList.contains("typing")) {
    streamBubble.classList.remove("typing");
    streamBubble.textContent = "";
  }
  streamBubble.textContent += text;
  scroll();
});
sky.on("ui", (name, version) => {
  const btn = $("updateReadyBtn");
  if (!btn) return;
  if (name === "updateProgress" && !btn.dataset.ready) {
    btn.hidden = !version;
    btn.disabled = true;
    if (version) btn.textContent = version;
    return;
  }
  if (name !== "updateReady" || !version) return;
  btn.dataset.ready = version;
  btn.disabled = false;
  btn.textContent = "v" + version + " ready · Restart";
  btn.hidden = false;
});
sky
  .invoke("updateState")
  .then((version) => {
    const btn = $("updateReadyBtn");
    if (btn && version) {
      btn.dataset.ready = version;
      btn.disabled = false;
      btn.textContent = "v" + version + " ready · Restart";
      btn.hidden = false;
    }
  })
  .catch(() => {});
if ($("updateReadyBtn"))
  $("updateReadyBtn").onclick = () => sky.invoke("installUpdate");
sky.on("voice-log", (role, text) => {
  if (!text) return;
  history.push({ role: role === "assistant" ? "assistant" : "user", content: text });
  add(role === "assistant" ? "punch" : "user", text);
});
sky.on("chat-model", (label) => {
  $("model").textContent = label || "Chat";
});
async function send() {
  const text = input.value.trim();
  if (!text || busy) return;
  busy = true;
  $("send").disabled = true;
  input.value = "";
  input.style.height = "auto";
  add("user", text);
  history.push({ role: "user", content: text });
  streamBubble = typing();
  try {
    const reply = await sky.invoke("chat", history.slice(-30));
    streamBubble.classList.remove("typing");
    if (!streamBubble.textContent) streamBubble.textContent = reply;
    history.push({ role: "assistant", content: streamBubble.textContent });
  } catch (e) {
    streamBubble.classList.remove("typing");
    streamBubble.textContent = String(e.message || e).replace(
      /^Error invoking remote method '[^']+': Error: /,
      "",
    );
    history.pop();
  }
  streamBubble = null;
  busy = false;
  $("send").disabled = false;
  input.focus();
  scroll();
}
$("composer").onsubmit = (e) => {
  e.preventDefault();
  send();
};
input.onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    send();
  }
};
input.oninput = () => {
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 160) + "px";
};
$("clear").onclick = () => {
  history.length = 0;
  messages.innerHTML = "";
  sky.invoke("clearChatHistory").catch(() => {});
  add("punch", "New chat. Ask me anything, or give a command.");
};
sky
  .invoke("chatHistory")
  .then((saved) => {
    if (!Array.isArray(saved) || !saved.length) return;
    for (const m of saved) {
      history.push({ role: m.role, content: m.content });
      add(m.role === "assistant" ? "punch" : "user", m.content);
    }
  })
  .catch(() => {});
input.focus();

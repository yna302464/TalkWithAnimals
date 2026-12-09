const chatEl = document.getElementById("chat");
const inputEl = document.getElementById("input");
const sendBtn = document.getElementById("send");

const AVATAR = "/static/img/huahua.jpg";
// 发给后端的历史消息（不含系统提示词）
const history = [];
let sending = false;

function scrollToBottom() {
  chatEl.scrollTop = chatEl.scrollHeight;
}

/** kind: "user" | "ai" | "error" */
function addMessage(text, kind) {
  const row = document.createElement("div");
  row.className = `msg ${kind === "user" ? "user" : "ai"}${kind === "error" ? " error" : ""}`;

  const img = document.createElement("img");
  img.className = "avatar small";
  img.src = AVATAR;
  img.alt = kind === "user" ? "游客" : "花花";

  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.textContent = text;

  row.append(img, bubble);
  chatEl.append(row);
  scrollToBottom();
  return row;
}

function addTyping() {
  const row = document.createElement("div");
  row.className = "msg ai";
  row.id = "typing";

  const img = document.createElement("img");
  img.className = "avatar small";
  img.src = AVATAR;
  img.alt = "花花";

  const bubble = document.createElement("div");
  bubble.className = "bubble typing";
  bubble.innerHTML = "<span></span><span></span><span></span>";

  row.append(img, bubble);
  chatEl.append(row);
  scrollToBottom();
  return row;
}

async function send() {
  const text = inputEl.value.trim();
  if (!text || sending) return;

  sending = true;
  sendBtn.disabled = true;
  inputEl.value = "";
  inputEl.style.height = "auto";

  addMessage(text, "user");
  const typing = addTyping();

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text, history }),
    });
    const data = await res.json();
    typing.remove();

    if (!res.ok || data.error) {
      addMessage(data.error || `请求失败（${res.status}）`, "error");
    } else {
      addMessage(data.reply, "ai");
      history.push({ role: "user", content: text });
      history.push({ role: "assistant", content: data.reply });
    }
  } catch (err) {
    typing.remove();
    addMessage(`网络好像断了：${err.message}`, "error");
  } finally {
    sending = false;
    sendBtn.disabled = false;
    inputEl.focus();
  }
}

sendBtn.addEventListener("click", send);

inputEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    send();
  }
});

// 输入框跟着内容长高
inputEl.addEventListener("input", () => {
  inputEl.style.height = "auto";
  inputEl.style.height = `${Math.min(inputEl.scrollHeight, 96)}px`;
});

inputEl.focus();

const chatEl = document.getElementById("chat");
const inputEl = document.getElementById("input");
const sendBtn = document.getElementById("send");

const AVATAR = "/static/img/huahua.jpg";
// 发给后端的历史消息（不含系统提示词）
const history = [];
let sending = false;

// 每个浏览器一个固定会话 ID，后台按它把对话分组
function getSessionId() {
  let sid = localStorage.getItem("hh_sid");
  if (!sid) {
    sid = crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    localStorage.setItem("hh_sid", sid);
  }
  return sid;
}
const SESSION_ID = getSessionId();

/* ---------------- 互动动作：聊天关键词触发 ---------------- */
const ACTIONS = [
  { name: "kiss", re: /亲亲|亲一口|么么|mua|啵啵|kiss/i, label: "亲亲中…" },
  { name: "hug", re: /抱抱|抱一下|hug/i, label: "抱抱中…" },
  { name: "run", re: /快跑|跑起来|逃跑|run/i, label: "快跑中…" },
];
const HEART_SVG =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">' +
  '<path d="M12 21s-7-4.5-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.5-9 9-9 9z" fill="currentColor"/>' +
  "</svg>";
const STATUS_IDLE = "在线 · 试着对我说「抱抱」「亲亲」「快跑」";

function detectAction(text) {
  const hit = ACTIONS.find((a) => a.re.test(text));
  return hit ? hit.name : null;
}

function playAction(name) {
  const stage = document.getElementById("stage");
  const status = document.getElementById("status");
  const act = ACTIONS.find((a) => a.name === name);
  if (!stage || !act) return;

  stage.classList.remove("act-kiss", "act-hug", "act-run");
  void stage.offsetWidth; // 强制重排，同一动作连续触发也能重播
  stage.classList.add("act-" + name);
  if (window.Panda3D) window.Panda3D.play(name); // 3D 模型同步做动作
  if (status) status.textContent = act.label;

  if (name === "kiss") {
    for (let i = 0; i < 5; i++) {
      const heart = document.createElement("span");
      heart.className = "heart";
      heart.innerHTML = HEART_SVG;
      heart.style.setProperty("--dx", `${(i - 2) * 14 + (Math.random() * 10 - 5)}px`);
      heart.style.animationDelay = `${i * 70}ms`;
      stage.append(heart);
      setTimeout(() => heart.remove(), 1400 + i * 70);
    }
  }

  setTimeout(() => {
    stage.classList.remove("act-" + name);
    if (status) status.textContent = STATUS_IDLE;
  }, 1050);
}

function scrollToBottom() {
  chatEl.scrollTop = chatEl.scrollHeight;
}

/* ---------------- 语音朗读：用浏览器自带的 TTS，零成本 ---------------- */
const ICON_SPEAK =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">' +
  '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/>' +
  '<path d="M16.4 8.6a5 5 0 0 1 0 6.8M18.8 6.2a8.4 8.4 0 0 1 0 11.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>' +
  "</svg>";
const ICON_STOP =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">' +
  '<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor"/>' +
  "</svg>";

let currentAudio = null;
let currentBtn = null;

/** 把 0-100 的进度写到按钮上，CSS 用 --p 画环形进度条 */
function setProgress(btn, pct) {
  btn.style.setProperty("--p", Math.max(0, Math.min(100, pct)).toFixed(1));
}

function resetSpeakBtn(btn) {
  btn.dataset.playing = "0";
  btn.innerHTML = ICON_SPEAK;
  btn.title = "朗读";
  btn.setAttribute("aria-label", "朗读");
  setProgress(btn, 0);
}

function markPlaying(btn) {
  btn.dataset.playing = "1";
  btn.innerHTML = ICON_STOP;
  btn.title = "停止";
  btn.setAttribute("aria-label", "停止");
}

/** 停掉正在播的音频，并把按钮复位 */
function stopAudio() {
  if (currentAudio) {
    const a = currentAudio;
    currentAudio = null;
    a.onended = null;
    a.onerror = null;
    a.pause();
    if (a.src) URL.revokeObjectURL(a.src);
  }
  document.querySelectorAll(".speak").forEach(resetSpeakBtn);
  currentBtn = null;
}

/** 服务端用 edge-tts 合成 mp3，任何浏览器（含微信）都能播 */
async function speak(text, btn) {
  if (currentBtn === btn && currentAudio && !currentAudio.paused) {
    stopAudio();
    return;
  }
  stopAudio();
  markPlaying(btn);
  setProgress(btn, 0);

  try {
    const res = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) {
      let msg = `语音失败（${res.status}）`;
      try {
        const err = await res.json();
        if (err && err.error) msg = err.error;
      } catch (_) {}
      throw new Error(msg);
    }

    const blob = await res.blob();
    const audio = new Audio(URL.createObjectURL(blob));
    currentAudio = audio;
    currentBtn = btn;

    // 音频有真实时长，进度条按播放位置精确推进
    audio.ontimeupdate = () => {
      if (audio.duration) setProgress(btn, (audio.currentTime / audio.duration) * 100);
    };
    audio.onended = () => {
      setProgress(btn, 100);
      const src = audio.src;
      currentAudio = null;
      currentBtn = null;
      setTimeout(() => {
        resetSpeakBtn(btn);
        if (src) URL.revokeObjectURL(src);
      }, 320);
    };
    audio.onerror = () => {
      resetSpeakBtn(btn);
      stopAudio();
    };
    await audio.play();
  } catch (err) {
    if (currentBtn === btn) stopAudio();
    addMessage(err.message || "语音播放失败", "error");
  }
}

function addSpeakButton(row, text) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "speak";
  btn.title = "朗读";
  btn.setAttribute("aria-label", "朗读");
  btn.innerHTML = ICON_SPEAK;
  btn.addEventListener("click", () => speak(text, btn));
  row.append(btn);
  return btn;
}

/* ---------------- 自动朗读开关 ---------------- */
const autoBtn = document.getElementById("autospeak");
let autoSpeak = localStorage.getItem("hh_autospeak") !== "0";

function renderAutoSpeak() {
  if (!autoBtn) return;
  autoBtn.textContent = autoSpeak ? "自动朗读：开" : "自动朗读：关";
  autoBtn.dataset.on = autoSpeak ? "1" : "0";
}

if (autoBtn) {
  autoBtn.addEventListener("click", () => {
    autoSpeak = !autoSpeak;
    localStorage.setItem("hh_autospeak", autoSpeak ? "1" : "0");
    renderAutoSpeak();
    if (!autoSpeak) stopAudio();
  });
  renderAutoSpeak();
}

/* iOS 等浏览器要求音频在用户手势内解锁一次 */
let audioUnlocked = false;
function unlockAudio() {
  if (audioUnlocked) return;
  audioUnlocked = true;
  try {
    const a = new Audio(
      "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA="
    );
    a.play().catch(() => {});
  } catch (_) {}
}

/* ---------------- 语音输入：录音 → 上传 PCM → 服务端离线识别 ---------------- */
const micBtn = document.getElementById("mic");
let recState = null;

function canRecord() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.isSecureContext);
}

function downsampleTo16k(input, inRate) {
  const ratio = inRate / 16000;
  if (ratio <= 1) return Float32Array.from(input);
  const length = Math.floor(input.length / ratio);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(Math.floor((i + 1) * ratio), input.length);
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    out[i] = sum / (end - start || 1);
  }
  return out;
}

async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx();
  if (ctx.state === "suspended") await ctx.resume();

  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const chunks = [];
  let samples = 0;

  processor.onaudioprocess = (e) => {
    const input = e.inputBuffer.getChannelData(0);
    const down = downsampleTo16k(input, ctx.sampleRate);
    chunks.push(down);
    samples += down.length;
    if (samples > 16000 * 20) stopRecording(); // 最长 20 秒
  };

  source.connect(processor);
  processor.connect(ctx.destination);
  recState = { stream, ctx, source, processor, chunks };

  stopAudio();
  micBtn.classList.add("recording");
  micBtn.title = "再点一下结束";
}

async function stopRecording() {
  if (!recState) return;
  const { stream, ctx, source, processor, chunks } = recState;
  recState = null;
  micBtn.classList.remove("recording");
  micBtn.title = "点一下说话，再点一下结束";

  try {
    processor.disconnect();
    source.disconnect();
    stream.getTracks().forEach((t) => t.stop());
    await ctx.close();
  } catch (_) {}

  const total = chunks.reduce((n, c) => n + c.length, 0);
  if (total < 1600) return;

  const pcm = new Int16Array(total);
  let offset = 0;
  chunks.forEach((c) => {
    for (let i = 0; i < c.length; i++) {
      const s = Math.max(-1, Math.min(1, c[i]));
      pcm[offset++] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
  });

  micBtn.disabled = true;
  try {
    const res = await fetch("/api/asr", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: pcm.buffer,
    });
    const data = await res.json();
    if (data.text) {
      inputEl.value = data.text;
      inputEl.dispatchEvent(new Event("input"));
      inputEl.focus();
    } else {
      addMessage(data.error || "没听清，再说一次好不好～", "error");
    }
  } catch (err) {
    addMessage(`语音识别失败：${err.message}`, "error");
  } finally {
    micBtn.disabled = false;
  }
}

if (micBtn) {
  micBtn.addEventListener("click", async () => {
    if (recState) {
      stopRecording();
      return;
    }
    if (!canRecord()) {
      addMessage(
        "这个地址不允许用麦克风。本机请用 http://127.0.0.1:5000 打开；手机上需要用 HTTPS 地址才能录音。",
        "error"
      );
      return;
    }
    try {
      await startRecording();
    } catch (err) {
      addMessage(`打不开麦克风：${err.message}`, "error");
    }
  });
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
  if (kind === "ai") {
    const btn = addSpeakButton(row, text);
    if (autoSpeak && btn) setTimeout(() => speak(text, btn), 150);
  }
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
  unlockAudio();

  addMessage(text, "user");
  const action = detectAction(text);
  if (action) playAction(action);
  const typing = addTyping();

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text, history, session_id: SESSION_ID, action }),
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

// 页面自带的欢迎语也补一个朗读按钮
document.querySelectorAll(".msg.ai").forEach((row) => {
  const bubble = row.querySelector(".bubble");
  const text = bubble && bubble.textContent.trim();
  if (text) addSpeakButton(row, text);
});

inputEl.focus();

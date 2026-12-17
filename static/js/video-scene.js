/* 花花：实拍背景 + 绿幕实时抠像的熊猫视频层，支持点击说话与随机动作切换 */

const stage = document.getElementById("stage");
const bgImg = document.getElementById("bg");
const canvas = document.getElementById("panda-canvas");
const grassFront = document.getElementById("grass-front");
const shadowEl = document.getElementById("panda-shadow");
const loading = document.getElementById("loading");
const hint = document.getElementById("hint");
const chatLog = document.getElementById("chat-log");
const inputbar = document.getElementById("inputbar");
const textInput = document.getElementById("text");
const audio = document.getElementById("voice");

/* 每个片段的摆放参数：scale = 画面高度占视口比例，groundY = 脚底在画面中的纵向位置，cx = 熊猫横向中心 */
const CLIPS = {
  idle: { src: "/static/media/idle.mp4", scale: 0.74, groundY: 1.0, cx: 0.5 },
  walk: { src: "/static/media/walk.mp4", scale: 0.66, groundY: 0.97, cx: 0.55 },
  eat: { src: "/static/media/eat.mp4", scale: 0.78, groundY: 1.0, cx: 0.5 },
  greet: { src: "/static/media/greet.mp4", scale: 0.76, groundY: 1.0, cx: 0.5 },
  listen: { src: "/static/media/listen.mp4", scale: 0.76, groundY: 1.0, cx: 0.5 },
  kiss: { src: "/static/media/kiss.mp4", scale: 0.76, groundY: 1.0, cx: 0.5 },
  hug: { src: "/static/media/hug.mp4", scale: 0.76, groundY: 1.0, cx: 0.5 },
};

/* 可点击部位：按视频画面内的归一化坐标定义（u 左→右，v 上→下） */
const ZONES = {
  default: {
    mouth: [[0.40, 0.18, 0.61, 0.33]],
    hands: [[0.25, 0.42, 0.42, 0.65], [0.58, 0.42, 0.75, 0.65]],
    feet: [[0.31, 0.76, 0.50, 1.0], [0.50, 0.76, 0.69, 1.0]],
  },
  eat: {
    mouth: [[0.42, 0.24, 0.63, 0.40]],
    hands: [[0.34, 0.50, 0.52, 0.74], [0.52, 0.50, 0.70, 0.74]],
    feet: [[0.30, 0.80, 0.50, 1.0], [0.50, 0.80, 0.70, 1.0]],
  },
  walk: {
    mouth: [[0.58, 0.30, 0.78, 0.48]],
    hands: [[0.46, 0.48, 0.66, 0.74], [0.66, 0.48, 0.86, 0.74]],
    feet: [[0.18, 0.78, 0.48, 1.0], [0.48, 0.78, 0.80, 1.0]],
  },
};

const GROUND_LINE = 0.84;   // 脚底在视口中的高度位置
const FADE_MS = 600;

const state = {
  known: false,
  busy: false,
  clip: "idle",
  talkToken: 0,
  pending: null,
  timer: 0,
  pan: 0,
  panDir: 0,
  fade: { from: null, to: null, start: 0 },
  sessionId: (() => {
    try {
      let sid = localStorage.getItem("hh_sid");
      if (!sid) {
        sid = Math.random().toString(36).slice(2, 10);
        localStorage.setItem("hh_sid", sid);
      }
      return sid;
    } catch (e) {
      return "anon";
    }
  })(),
  history: [],
};

/* ---------------- WebGL：绿幕抠像 ---------------- */
const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: false });
if (!gl) {
  loading.textContent = "这个浏览器不支持 WebGL，换 Chrome 或 Safari 试试";
}

const VS = `
attribute vec2 aPos;
uniform vec4 uRect;      // x0, y0, x1, y1（NDC）
varying vec2 vUv;
void main() {
  vec2 t = aPos * 0.5 + 0.5;
  vUv = t;
  gl_Position = vec4(mix(uRect.xy, uRect.zw, t), 0.0, 1.0);
}`;

const FS = `
precision mediump float;
uniform sampler2D uTex;
uniform float uAlpha;
uniform float uFlip;
uniform float uT0;
uniform float uT1;
varying vec2 vUv;
void main() {
  vec2 uv = vec2(mix(vUv.x, 1.0 - vUv.x, uFlip), 1.0 - vUv.y);
  vec4 c = texture2D(uTex, uv);
  float rb = max(c.r, c.b);
  float key = c.g - rb;                      // 绿幕上数值大
  float a = 1.0 - smoothstep(uT0, uT1, key);
  // 去绿边：只在半透明边缘把绿色压回红蓝水平，避免熊猫毛色发灰
  float spill = (1.0 - a) * step(0.0, key);
  c.g = c.g - spill * max(0.0, c.g - rb - 0.03);
  float outA = a * uAlpha;
  if (outA < 0.02) discard;
  gl_FragColor = vec4(c.rgb * outA, outA);
}`;

function compile(type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  return sh;
}

const program = gl.createProgram();
gl.attachShader(program, compile(gl.VERTEX_SHADER, VS));
gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FS));
gl.linkProgram(program);
gl.useProgram(program);

const quad = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, quad);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
const aPos = gl.getAttribLocation(program, "aPos");
gl.enableVertexAttribArray(aPos);
gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

const uni = {
  rect: gl.getUniformLocation(program, "uRect"),
  tex: gl.getUniformLocation(program, "uTex"),
  alpha: gl.getUniformLocation(program, "uAlpha"),
  flip: gl.getUniformLocation(program, "uFlip"),
  t0: gl.getUniformLocation(program, "uT0"),
  t1: gl.getUniformLocation(program, "uT1"),
};
gl.uniform1f(uni.t0, 0.015);
gl.uniform1f(uni.t1, 0.055);
gl.enable(gl.BLEND);
gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
gl.clearColor(0, 0, 0, 0);

function makeVideo(src) {
  const v = document.createElement("video");
  v.src = src;
  v.muted = true;
  v.playsInline = true;
  v.loop = true;
  v.preload = "auto";
  v.setAttribute("playsinline", "");
  return v;
}

const videos = {};
Object.entries(CLIPS).forEach(([key, cfg]) => {
  videos[key] = { video: makeVideo(cfg.src), texture: null, ready: false, cfg };
});

Object.entries(videos).forEach(([key, item]) => {
  item.video.addEventListener("canplay", () => {
    if (!item.texture) item.texture = createTexture(item.video);
    item.ready = true;
    if (!state.known) {
      state.known = true;
      loading.classList.add("gone");
      videos.idle.video.play();
    } else if (state.pending === key) {
      setClip(key);
    }
  });
});

function createTexture(video) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return tex;
}

/* ---------------- 片段切换 ---------------- */
function setClip(name, { restart = true } = {}) {
  const next = videos[name];
  if (!next) return;
  if (!next.ready) {
    state.pending = name;               // 还没缓冲好，等 canplay 后再切
    next.video.play().catch(() => {});
    return;
  }
  state.pending = null;
  for (const [key, item] of Object.entries(videos)) {
    if (key === name) {
      if (restart) item.video.currentTime = 0;
      item.video.play().catch(() => {});
    } else if (item.video !== state.fade.from) {
      item.video.pause();
    }
  }
  state.fade = { from: videos[state.clip], to: next, start: performance.now() };
  state.clip = name;
}

function scheduleNext() {
  clearTimeout(state.timer);
  const delay = 7000 + Math.random() * 7000;
  state.timer = setTimeout(() => {
    if (state.busy) {
      scheduleNext();
      return;
    }
    const roll = Math.random();
    if (roll < 0.34) {
      startWalk();
    } else if (roll < 0.62) {
      setClip("eat");
      setTimeout(() => { if (!state.busy) setClip("idle"); }, 9000);
    } else if (roll < 0.74) {
      setClip("listen");
      setTimeout(() => { if (!state.busy) setClip("idle"); }, 6000);
    } else {
      setClip("idle");
    }
    scheduleNext();
  }, delay);
}

function startWalk() {
  setClip("walk");
  const dir = Math.random() > 0.5 ? 1 : -1;
  state.panDir = dir;
  state.panFrom = state.pan;
  state.panTo = dir * (0.1 + Math.random() * 0.12);
  state.walkStart = performance.now();
  state.walkMs = 4200;
  setTimeout(() => {
    if (!state.busy) {
      setClip("idle");
      state.panDir = 0;
    }
  }, 4200);
}

/* ---------------- 渲染 ---------------- */
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(canvas.clientWidth * dpr);
  canvas.height = Math.floor(canvas.clientHeight * dpr);
  gl.viewport(0, 0, canvas.width, canvas.height);
}
window.addEventListener("resize", resize);

function rectFor(cfg, pan) {
  const vw = canvas.clientWidth;
  const vh = canvas.clientHeight;
  const h = cfg.scale * vh;
  const w = h * (16 / 9);
  const cx = vw * (0.5 + pan);
  const groundPx = vh * GROUND_LINE;
  const top = groundPx - cfg.groundY * h;
  return { left: cx - w / 2, top, w, h, vw, vh };
}

function rectNdc(r) {
  const x0 = (r.left / r.vw) * 2 - 1;
  const x1 = ((r.left + r.w) / r.vw) * 2 - 1;
  const y1 = 1 - (r.top / r.vh) * 2;
  const y0 = 1 - ((r.top + r.h) / r.vh) * 2;
  return [x0, y0, x1, y1];
}

function drawVideo(item, alpha, pan, flip) {
  if (!item || !item.ready) return;
  gl.bindTexture(gl.TEXTURE_2D, item.texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, item.video);
  gl.uniform4fv(uni.rect, rectNdc(rectFor(item.cfg, pan)));
  gl.uniform1f(uni.alpha, alpha);
  gl.uniform1f(uni.flip, flip ? 1 : 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

function render(now) {
  resize();
  gl.clear(gl.COLOR_BUFFER_BIT);

  const { from, to, start } = state.fade;
  const k = Math.min(1, (now - start) / FADE_MS);
  if (from && to && from !== to && k < 1) {
    drawVideo(from, 1 - k, state.pan, state.panDir < 0);
    drawVideo(to, k, state.pan, state.panDir < 0);
  } else {
    drawVideo(videos[state.clip], 1, state.pan, state.panDir < 0);
  }
  if (state.fade.from && k >= 1) state.fade.from = null;

  // 走动位移
  if (state.panDir !== 0) {
    const t = Math.min(1, (now - state.walkStart) / state.walkMs);
    state.pan = state.panFrom + (state.panTo - state.panFrom) * t;
  } else if (state.pan !== 0) {
    state.pan *= 0.94;
    if (Math.abs(state.pan) < 0.001) state.pan = 0;
  }

  // 脚下阴影跟着熊猫走
  const vh = canvas.clientHeight;
  shadowEl.style.bottom = `${(1 - GROUND_LINE) * 100 - 1.5}%`;
  shadowEl.style.transform = `translateX(${state.pan * 100}vw) scale(${state.clip === "walk" ? 1.1 : 1})`;
  shadowEl.style.opacity = state.clip === "walk" ? 0.5 : 0.42;

  requestAnimationFrame(render);
}

/* ---------------- 对话 ---------------- */
/* 敏感词打码：词表和 app.py 共用，由模板注入 */
const MASK_RE = (() => {
  const words = (window.HH_POLICY || []).filter(Boolean);
  if (!words.length) return null;
  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`(${escaped.join("|")})`, "gi");
})();

function maskSensitive(text) {
  return MASK_RE ? text.replace(MASK_RE, (m) => "*".repeat(m.length)) : text;
}

/* 对话记录：新消息追加到最下方，旧的自然往上走，超出容器后淡出并由 JS 回收 */
function pushBubble(text, who) {
  if (!text) return;
  const el = document.createElement("div");
  el.className = `bubble ${who}`;
  el.textContent = text;
  chatLog.appendChild(el);
  requestAnimationFrame(() => el.classList.add("show"));

  // 只保留最近 7 条，避免无限堆叠
  while (chatLog.children.length > 7) {
    chatLog.removeChild(chatLog.firstElementChild);
  }
}

function showBubble(text) {
  pushBubble(text, "ai");
}

function showUserBubble(text) {
  pushBubble(text, "user");
}

function cleanLine(text) {
  return (text || "")
    .replace(/（[^）]*）/g, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/【[^】]*】/g, "")
    .trim();
}

async function fetchLine(message, action) {
  try {
    const resp = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        action: action || "",
        session_id: state.sessionId,
        history: state.history.slice(-6),
      }),
    });
    const data = await resp.json();
    if (!resp.ok) return data.error || "花花没听清～";
    return data.reply || "";
  } catch (err) {
    return "花花这会儿有点卡住了，等一下再聊好不好～";
  }
}

async function speak(text) {
  try {
    const resp = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!resp.ok) return;
    const blob = await resp.blob();
    audio.src = URL.createObjectURL(blob);
    await audio.play();
    await new Promise((resolve) => {
      const done = () => {
        audio.removeEventListener("ended", done);
        resolve();
      };
      audio.addEventListener("ended", done);
      setTimeout(done, 20000);
    });
  } catch (err) {
    /* 语音失败不影响文字 */
  }
}

async function respond(message, { greeting = false, action = "", clip = "" } = {}) {
  if (!state.known || state.busy) return;
  state.busy = true;
  const token = (state.talkToken += 1);
  clearTimeout(state.timer);
  const target = clip || (greeting ? "greet" : "listen");
  setClip(videos[target] ? target : "greet", { restart: true });

  const raw = await fetchLine(
    greeting
      ? "（游客点了点你，站在你面前等你说话。请主动开口，用一句话打招呼，并问他想了解什么。）"
      : message,
    action
  );
  if (token !== state.talkToken) return;
  const line = cleanLine(raw) || raw;

  state.history.push({ role: "user", content: maskSensitive(message) || "（戳了戳你）" });
  state.history.push({ role: "assistant", content: line });
  showBubble(line);
  await speak(line);
  if (token !== state.talkToken) return;

  state.busy = false;
  setClip("idle");
  scheduleNext();
}

function interruptTalk() {
  if (!state.busy) return;
  state.talkToken += 1;
  audio.pause();
  state.busy = false;
}

/* ---------------- 交互 ---------------- */
function zoneAt(x, y) {
  const item = videos[state.clip];
  if (!item) return null;
  const r = rectFor(item.cfg, state.pan);
  const u = (x - r.left) / r.w;
  const v = (y - r.top) / r.h;
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;
  const zones = ZONES[state.clip] || ZONES.default;
  const hit = (z) => u >= z[0] && v >= z[1] && u <= z[2] && v <= z[3];
  if (zones.mouth.some(hit)) return "mouth";
  if (zones.hands.some(hit)) return "hands";
  if (zones.feet.some(hit)) return "feet";
  return "body";
}

function onTap(event) {
  const box = canvas.getBoundingClientRect();
  const x = event.clientX - box.left;
  const y = event.clientY - box.top;

  if (state.busy) {
    interruptTalk();
    setClip("idle");
    scheduleNext();
    return;
  }

  const zone = zoneAt(x, y);
  if (!zone) return;

  if (zone === "feet") {
    startWalk();                       // 点脚：走一走
    return;
  }
  state.panDir = 0;
  if (zone === "mouth") {
    respond("（游客亲了你一下）", { action: "kiss", clip: "kiss" });   // 点嘴：亲亲
    return;
  }
  if (zone === "hands") {
    respond("（游客给了你一个大大的拥抱）", { action: "hug", clip: "hug" });  // 点手：抱抱
    return;
  }
  respond("", { greeting: true });    // 点身体：打招呼
}

canvas.addEventListener("pointerdown", onTap);

/* 文字里的动作指令：打字说「亲亲 / 抱抱 / 快跑」也能触发对应片段 */
const TEXT_ACTIONS = [
  { words: ["亲亲", "么么", "亲一下", "亲一口", "kiss"], action: "kiss", clip: "kiss" },
  { words: ["抱抱", "抱一下", "拥抱", "hug"], action: "hug", clip: "hug" },
  { words: ["快跑", "跑起来", "跑一跑", "run"], action: "run", clip: "walk" },
];

function matchTextAction(text) {
  const lower = text.toLowerCase();
  return TEXT_ACTIONS.find((item) => item.words.some((w) => lower.includes(w))) || null;
}

inputbar.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = textInput.value.trim();
  if (!text) return;
  textInput.value = "";
  textInput.blur();
  interruptTalk();
  showUserBubble(maskSensitive(text));

  const textAction = matchTextAction(text);
  if (textAction && textAction.action === "run") {
    startWalk();                                   // 「快跑」直接走一段，不打扰模型
    return;
  }
  respond(text, textAction ? { action: textAction.action, clip: textAction.clip } : { clip: "listen" });
});

/* 首屏解锁音频 */
function unlock() {
  audio.play().catch(() => {});
  window.removeEventListener("pointerdown", unlock);
}
window.addEventListener("pointerdown", unlock);

resize();
requestAnimationFrame(render);
setTimeout(() => {
  if (!state.known) {
    loading.textContent = "花花正在慢慢走过来…";
  }
  scheduleNext();
}, 1500);

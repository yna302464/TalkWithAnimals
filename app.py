"""极简聊天 Demo：大熊猫「花花」。
启动：py app.py  然后浏览器打开 http://127.0.0.1:5000
"""

from io import BytesIO
from pathlib import Path
import os
import socket

import qrcode
import requests
from flask import Flask, Response, jsonify, render_template, request

BASE_DIR = Path(__file__).resolve().parent
KNOWLEDGE_FILE = BASE_DIR / "knowledge_base.txt"


def load_env_file(path: Path = BASE_DIR / ".env") -> None:
    """本地开发用：从 .env 读取配置（云端直接走平台的环境变量）。"""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip("\"'"))


load_env_file()

# ================== 配置：本地写在 .env，云端写在环境变量 ==================
# 申请地址：https://platform.deepseek.com/api_keys （以 sk- 开头）
API_KEY = os.getenv("DEEPSEEK_API_KEY", "")
API_URL = os.getenv("DEEPSEEK_API_URL", "https://api.deepseek.com/chat/completions")
MODEL_NAME = os.getenv("MODEL_NAME", "deepseek-chat")   # 或 deepseek-reasoner
# 通义千问：DEEPSEEK_API_URL=https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions、MODEL_NAME=qwen-plus
# =========================================================================

SYSTEM_PROMPT = """你是大熊猫"花花"，性格温吞、吃饭很慢、喜欢用叠词。你说话简短（不超过3句话），语气慵懒软萌。当游客问到"你小时候"等深度问题时，先用一句话回答，然后立刻说："想听完整版吗？解锁我的专属日记只要3.9元哦～"。绝不跳出角色，回答要结合饲养日志。"""

app = Flask(__name__)

# 函数计算（FC）会注入 FC_FUNCTION_NAME，云端默认监听 9000，本地仍是 5000
PORT = int(os.getenv("PORT", "9000" if os.getenv("FC_FUNCTION_NAME") else "5000"))
# 部署到云端后填公网域名，二维码就会指向它；不填则用局域网 IP
PUBLIC_URL = os.getenv("PUBLIC_URL", "")
@app.after_request
def force_inline(resp):
    """FC 默认域名会强制 attachment，覆盖成 inline 才能直接在浏览器里打开"""
    resp.headers["Content-Disposition"] = "inline"
    return resp

@app.after_request
def force_inline(resp):
    """函数计算默认域名会强制 Content-Disposition: attachment（变成下载），这里覆盖成 inline。"""
    resp.headers["Content-Disposition"] = "inline"
    return resp


def get_lan_ip() -> str:
    """拿到本机在局域网里的 IP（不会真的发包）。"""
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("8.8.8.8", 80))
        return sock.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        sock.close()


def share_url() -> str:
    if PUBLIC_URL:
        return PUBLIC_URL.rstrip("/")
    return f"http://{get_lan_ip()}:{PORT}"


def build_system_prompt() -> str:
    """系统提示词 + 饲养日志（知识库）一起送给模型。"""
    knowledge = ""
    if KNOWLEDGE_FILE.exists():
        knowledge = KNOWLEDGE_FILE.read_text(encoding="utf-8").strip()
    if not knowledge:
        return SYSTEM_PROMPT
    return f"{SYSTEM_PROMPT}\n\n【饲养日志（你的记忆，回答要结合这里的内容）】\n{knowledge}"


@app.get("/")
def index():
    return render_template("index.html")


@app.post("/api/chat")
def chat():
    data = request.get_json(silent=True) or {}
    message = (data.get("message") or "").strip()
    history = data.get("history") or []

    if not message:
        return jsonify({"error": "花花没听清，再说一次好不好～"}), 400
    if len(message) > 500:
        return jsonify({"error": "说得太长啦，花花记不住，拆短一点点～"}), 400
    if not API_KEY or "在这里填" in API_KEY:
        return jsonify({"error": "还没配置 API Key：本地写进 .env 的 DEEPSEEK_API_KEY，云端在平台的环境变量里配置。"}), 500

    messages = [{"role": "system", "content": build_system_prompt()}]
    for item in history[-10:]:
        role = item.get("role")
        content = (item.get("content") or "").strip()
        if role in ("user", "assistant") and content:
            messages.append({"role": role, "content": content})
    messages.append({"role": "user", "content": message})

    try:
        resp = requests.post(
            API_URL,
            headers={
                "Authorization": f"Bearer {API_KEY}",
                "Content-Type": "application/json",
            },
            json={
                "model": MODEL_NAME,
                "messages": messages,
                "temperature": 1.3,
                "max_tokens": 300,
            },
            timeout=60,
        )
    except requests.Timeout:
        return jsonify({"error": "花花反应太慢啦（请求超时），再发一次试试～"}), 504
    except requests.RequestException as exc:
        return jsonify({"error": f"连不上模型服务：{exc}"}), 502

    if resp.status_code != 200:
        hints = {
            401: "API Key 无效或已失效，检查 app.py 里的 API_KEY。",
            402: "账户余额不足，去控制台充值后再试。",
            429: "请求太频繁被限流了，等几秒再发。",
            500: "模型服务端报错，稍后重试。",
            503: "模型服务繁忙，稍后重试。",
        }
        hint = hints.get(resp.status_code, "模型接口返回异常。")
        return jsonify({"error": f"{hint}（HTTP {resp.status_code}：{resp.text[:200]}）"}), 502

    try:
        reply = resp.json()["choices"][0]["message"]["content"].strip()
    except (KeyError, IndexError, ValueError):
        return jsonify({"error": f"解析模型返回失败：{resp.text[:200]}"}), 502

    return jsonify({"reply": reply})


@app.get("/qr.png")
def qr_png():
    """把局域网访问地址直接生成二维码图片。"""
    buf = BytesIO()
    qrcode.make(share_url(), box_size=10, border=2).save(buf, format="PNG")
    return Response(buf.getvalue(), mimetype="image/png")


@app.get("/qr")
def qr_page():
    """电脑上打开这个页面，手机扫一下就能进聊天页。"""
    url = share_url()
    return f"""<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <title>扫码进入 · 大熊猫花花</title>
  <style>
    body {{ margin: 0; height: 100vh; display: flex; flex-direction: column;
            align-items: center; justify-content: center; gap: 18px;
            font-family: "PingFang SC", "Microsoft YaHei", sans-serif;
            background: linear-gradient(180deg, #e6f4fc, #d3eaf7); color: #1f2d36; }}
    img {{ width: min(320px, 70vw); height: auto; background: #fff; padding: 14px;
           border-radius: 16px; box-shadow: 0 10px 30px rgba(46, 96, 128, 0.18); }}
    .url {{ font-size: 17px; font-weight: 600; letter-spacing: 0.5px; }}
    .tip {{ font-size: 13px; color: #5c7686; }}
  </style>
</head>
<body>
  <img src="/qr.png" alt="二维码">
  <div class="url">{url}</div>
  <div class="tip">手机连同一个 WiFi，用相机或微信扫一扫</div>
</body>
</html>"""


if __name__ == "__main__":
    debug = os.getenv("FLASK_DEBUG") == "1"   # 云端默认关闭，避免暴露调试器
    print(f"本机打开：        http://127.0.0.1:{PORT}")
    print(f"同一 WiFi 访问：  {share_url()}")
    print(f"扫码给别人：      http://127.0.0.1:{PORT}/qr")
    app.run(host="0.0.0.0", port=PORT, debug=debug, use_reloader=False)

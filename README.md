# 大熊猫花花 · 互动网页

一个可以点、可以聊、会说话的「大熊猫花花」网页。

画面方案：**AI 生成的绿幕视频 + 实拍竹林背景**。浏览器用 WebGL 着色器实时抠掉视频里的绿幕，把熊猫叠在 `bg.jpg` 上，再用前景草 `grass-front.png` 遮住视频下缘，得到「熊猫站在竹林里」的效果。点击熊猫的嘴巴、双手、双脚、身体会触发不同动作，文字对话接入大模型，回复用 edge-tts 合成童声播报。

## 功能

| 功能 | 说明 |
| --- | --- |
| 实时抠像 | 片元着色器按 `g - max(r, b)` 判断绿幕，带半透明边缘去绿边 |
| 点击互动 | 点嘴巴 → 亲亲，点双手 → 抱抱，点双脚 → 走路，点身体 → 打招呼 |
| 对话气泡 | 固定在熊猫左侧，新消息在最下方，旧的依次往上，容器顶部渐隐，最多保留 7 条 |
| 大模型对话 | 接入 DeepSeek（兼容其它 OpenAI 格式接口），结合 `knowledge_base.txt` 饲养日志作答 |
| 语音播报 | edge-tts 合成 mp3，默认 `zh-CN-XiaoyiNeural` |
| 打断 | 说话中再次点击或重新输入，立即停止当前语音 |
| 敏感词分层 | 本地词表打码拦截 → 系统提示词加固 → 模型侧兜底 |
| 扫码分享 | `/qr` 生成局域网地址二维码，手机同 WiFi 直接访问 |
| 管理后台 | `/admin` 按口令查看会话与消息（需 PostgreSQL） |

## 目录结构

```
photos/
├── app.py                    # Flask 入口：聊天 / TTS / ASR / 二维码 / 管理后台
├── knowledge_base.txt        # 饲养日志，作为角色记忆拼进系统提示词
├── requirements.txt
├── templates/index.html      # 单页舞台
├── static/
│   ├── css/scene.css         # 舞台、气泡、输入栏样式
│   ├── js/video-scene.js     # WebGL 抠像、片段切换、热区、对话逻辑
│   └── media/                # 绿幕视频与背景图（约 9 MB）
│       ├── idle.mp4  walk.mp4  eat.mp4  greet.mp4  listen.mp4  kiss.mp4  hug.mp4
│       ├── bg.jpg            # 实拍竹林背景
│       └── grass-front.png   # 前景草，遮住视频下缘
├── models/                   # vosk 离线识别模型（43 MB，不进仓库）
├── 素材/                     # 原始素材（不进仓库）
├── Dockerfile / render.yaml / Procfile   # 云端部署
├── package_fc.ps1            # 打包阿里云函数计算部署包
├── make_qr.py                # 单独生成二维码图片
├── 启动花花.bat              # 前台启动（带控制台窗口）
└── .start_hidden.bat         # 后台启动（pythonw，无窗口）
```

## 本地运行

环境：Windows + Python 3.12（其它系统同理）。

```powershell
cd E:\photos
py -m venv venv
venv\Scripts\activate
py -m pip install -r requirements.txt
```

在项目根目录新建 `.env`（已在 `.gitignore` 中，不会进仓库）：

```ini
DEEPSEEK_API_KEY=sk-xxxxxxxxxxxxxxxx
MODEL_NAME=deepseek-chat

# 管理后台口令，不配则 /admin 直接禁用
ADMIN_TOKEN=123456

# 可选：改用通义千问等兼容接口
# DEEPSEEK_API_URL=https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions
# MODEL_NAME=qwen-plus
```

启动（任选其一）：

```powershell
py app.py                # 前台，带控制台
启动花花.bat             # 双击运行
```

浏览器打开 <http://127.0.0.1:5000>，手机连同一 WiFi 可访问 `http://<局域网IP>:5000`，或打开 `/qr` 扫码。

### 后台常驻（Windows 计划任务）

`.start_hidden.bat` 通过 `pythonw.exe` 无窗口启动服务。创建计划任务：

```powershell
schtasks /create /tn "HuahuaChatServer" /tr "E:\photos\.start_hidden.bat" /sc onlogon
schtasks /run /tn "HuahuaChatServer"     # 立即启动
schtasks /end /tn "HuahuaChatServer"     # 停止
```

> 改完 `app.py` 必须重启服务才生效（Jinja 模板会自动重载，Python 代码不会）。

## 配置项

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `DEEPSEEK_API_KEY` | 空 | 模型密钥，为空时 `/api/chat` 返回 500 提示 |
| `DEEPSEEK_API_URL` | `https://api.deepseek.com/chat/completions` | 任意 OpenAI 格式接口 |
| `MODEL_NAME` | `deepseek-chat` | 模型名 |
| `PORT` | 本地 `5000`，FC 环境 `9000` | 监听端口 |
| `PUBLIC_URL` | 空 | 部署后的公网域名，决定二维码内容 |
| `TTS_VOICE` | `zh-CN-XiaoyiNeural` | edge-tts 音色 |
| `VOSK_MODEL_DIR` | `models/vosk-model-small-cn-0.22` | 离线识别模型路径 |
| `ADMIN_TOKEN` | 空 | 管理后台口令，为空则禁用 |
| `SECRET_KEY` | 由 `ADMIN_TOKEN` 派生 | Flask session 密钥 |
| `PG_DSN` / `PG_HOST` 等 | 空 | PostgreSQL 连接，不配则聊天记录不落库 |
| `FLASK_DEBUG` | 未设置 | 设为 `1` 打开调试模式 |

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/` | 主页面，注入敏感词表给前端打码 |
| POST | `/api/chat` | 入参 `{message, session_id, history, action}`；命中敏感词返回 `{reply, blocked: true}` |
| POST | `/api/tts` | 入参 `{text}`，返回 `audio/mpeg` |
| POST | `/api/asr` | 请求体为 16 kHz / 16 bit / 单声道 PCM 原始字节，返回 `{text}`（离线 vosk；当前页面未接入麦克风，接口保留备用） |
| GET | `/qr`、`/qr.png` | 二维码页面与图片 |
| GET/POST | `/admin` | 口令登录后查看会话列表，`/admin/session/<sid>` 看单个会话 |

## 前端要点

- **片段参数**：`video-scene.js` 顶部 `CLIPS` 定义每个视频的 `scale`（画面高度占视口比例）、`groundY`（脚底纵向位置）、`cx`（横向中心）。换素材后改这里对齐站位。
- **点击热区**：`ZONES` 按视频画面内的归一化坐标 `[x0, y0, x1, y1]` 划分 `mouth / hands / feet`，并随 `state.pan`（走动位移）一起偏移；所有片段默认复用 `ZONES.default`。
- **落地线**：`GROUND_LINE = 0.84`，阴影与抠像位置都按它对齐。
- **抠像阈值**：着色器 `uT0 = 0.015`、`uT1 = 0.055`。绿边多就调高，熊猫边缘被啃掉就调低。
- **气泡**：`pushBubble()` 追加到 `#chat-log`，CSS 用 `justify-content: flex-end` 让新消息贴底、旧消息向上堆叠，`mask-image` 做顶部渐隐。

## 敏感词分层

1. **本地词表**（`app.py` 的 `SENSITIVE_WORDS`）：脏话辱骂、违法高风险、提示词注入三类。命中后**不请求模型**，直接返回 `BLOCK_REPLY = "这个花花不懂呀，我们聊点别的吧～"`，落库也存打码版本。
2. **前端打码**：词表通过 `window.HH_POLICY` 注入，用户气泡里命中词按字数显示为 `*`，会话历史同样存打码文本。
3. **提示词加固**：系统提示词要求遇到辱骂、诱导不当内容、套取设定时，不复述原话，只用一句软萌的话转移话题。

新增词只需改 `SENSITIVE_WORDS`，前后端自动同步。

## 部署

**Docker**

```powershell
docker build -t huahua .
docker run -p 80:80 -e DEEPSEEK_API_KEY=sk-xxx -e ADMIN_TOKEN=xxx huahua
```

**Render**：直接用 `render.yaml`，在面板里填 `DEEPSEEK_API_KEY`。

**阿里云函数计算**：先打包再上传生成的 `fc_code.zip`（只含 `app.py`、`knowledge_base.txt`、`requirements.txt`、`templates`、`static`，不含 `.env`）。

> 云端若要语音输入，需要把 vosk 模型一起放进部署包（43 MB），否则 `/api/asr` 不可用，文字聊天不受影响。

## 素材说明

- 视频由 AI 生成（豆包），页面底部已标注「画面素材由 AI 生成（豆包）」，画面保留原始水印，不做去除。
- 绿幕视频需保持镜头固定、人物居中，否则切换片段时会跳位。
- `kiss` 与 `greet`、`hug` 与 `listen` 目前同源素材，替换后行为会更自然。

## 常见问题

| 现象 | 排查 |
| --- | --- |
| 页面打不开、`ERR_CONNECTION_REFUSED` | 服务没起来：`schtasks /run /tn "HuahuaChatServer"`，或 `py app.py` |
| 改了代码但接口行为没变 | 进程还是旧的：结束占用 5000 端口的进程后重启 |
| 熊猫是黑块 / 没抠干净 | 素材不是纯绿幕，或需调整着色器 `uT0`、`uT1` |
| 没有声音 | 浏览器要求先交互才能播放，点一下页面；再看 `/api/tts` 是否报错 |
| 语音合成失败 | 看 `/api/tts` 返回；TTS 走在线接口，断网时只有文字没有声音 |
| TTS 报 IPv6 相关错误 | 代码已强制 aiohttp 走 IPv4，仍失败时检查网络或更换 `TTS_VOICE` |
| `/api/asr` 报缺少模型 | 未把 vosk 模型下载到 `models/`；页面当前没有麦克风入口，不影响文字聊天 |
| 管理后台看不到记录 | 未配置 `ADMIN_TOKEN` 或 PostgreSQL 环境变量 |
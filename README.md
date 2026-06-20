# Virtual VTuber - 实时互动虚拟主播系统

一个基于浏览器的实时虚拟主播系统，集成了**AI变声**、**面部捕捉**和**3D虚拟形象渲染**。

## 🌟 系统架构

```
┌──────────────────────────────────────────────────────────────┐
│                        前端 (浏览器)                          │
│  ┌──────────────┐  ┌──────────────┐  ┌────────────────────┐  │
│  │  音视频采集   │  │ WebSocket    │  │  Three.js 3D渲染    │  │
│  │ (摄像头+麦)   │→ │ 客户端       │  │  (虚拟形象+面部驱动) │  │
│  └──────────────┘  └──────┬───────┘  └────────────────────┘  │
│                            │ ↑                               │
└────────────────────────────┼─┼───────────────────────────────┘
                             │ │ WS/ws/frontend
                             │ │
┌────────────────────────────▼─▼───────────────────────────────┐
│                    服务端网关 (Node.js)                       │
│  ┌─────────────────────────────────────────────────────────┐ │
│  │  Express + ws (WebSocket服务)                           │ │
│  │  • /ws/frontend  ←→ 浏览器客户端                        │ │
│  │  • /ws/ai        ←→ AI处理节点                          │ │
│  │  • SessionManager 会话管理 / 路由分发                    │ │
│  └─────────────────────────────────────────────────────────┘ │
└─────────────────────────────┬─▲───────────────────────────────┘
                              │ │ WS/ws/ai
                              │ │
┌─────────────────────────────▼─┼──────────────────────────────┐
│                   AI处理节点 (Python)                         │
│  ┌─────────────────────────────────────────────────────────┐ │
│  │  VoiceProcessor (异步处理管线)                           │ │
│  │  • 音调/共振峰变换 (SOLA算法实现)                        │ │
│  │  • 机器人声模式 (相位去除)                                │ │
│  │  • 回声+合唱效果                                          │ │
│  │  • 音频能量/特征提取 (驱动口型)                           │ │
│  └─────────────────────────────────────────────────────────┘ │
└───────────────────────────────────────────────────────────────┘
```

## 📁 项目结构

```
wb67/
├── gateway/                     # 服务端网关 (Node.js)
│   ├── package.json
│   └── src/
│       ├── index.js             # 入口：HTTP+静态文件+双WS路由
│       ├── SessionManager.js    # 会话管理（UUID生成/清理/活动检测）
│       ├── FrontendGateway.js   # 前端WS网关：接收音频+面部数据，转发给AI
│       └── AIGateway.js         # AI WS网关：AI节点注册/会话分配/处理结果回传
│
├── ai-service/                  # AI处理模块 (Python)
│   ├── requirements.txt
│   └── src/
│       ├── ai_service.py        # WebSocket客户端+异步处理流水线（三队列）
│       └── voice_processor.py   # 变声核心算法（SOLA+共振峰+效果器）
│
├── frontend/                    # 前端3D渲染+采集模块
│   ├── index.html               # 主页面（暗色渐变主题UI）
│   ├── css/
│   │   └── style.css            # 完整样式（响应式+玻璃拟态+渐变）
│   └── js/
│       ├── app.js               # 应用控制器（VTuberApp主类）
│       ├── audio_capture.js     # 麦克风采集/处理后音频播放
│       ├── video_capture.js     # 摄像头采集
│       ├── ws_client.js         # WebSocket客户端（自动重连+心跳+统计）
│       ├── face_tracker.js      # 面部追踪（MediaPipe/模拟数据兜底）
│       └── avatar3d.js          # Three.js 3D虚拟形象（程序化建模+BlendShape）
│
├── install.bat                  # Windows一键安装依赖
├── start-all.bat                # 一键启动全部服务
├── run-gateway.bat              # 仅启动服务端
└── run-ai.bat                   # 仅启动AI节点
```

## 🚀 快速启动 (Windows)

### 1. 环境要求
- **Node.js** ≥ 18 (需 `npm`)
- **Python** ≥ 3.10 (需 `pip`)
- 现代浏览器 (Chrome/Edge/Firefox，需摄像头+麦克风权限)

### 2. 安装依赖
```bat
install.bat
```

### 3. 启动服务
```bat
:: 方式一：一键启动全部
start-all.bat

:: 方式二：分窗口启动（推荐，可分别看日志）
:: 窗口1：
run-gateway.bat
:: 窗口2：
run-ai.bat
```

### 4. 访问
浏览器打开 **http://localhost:3000** → 点击 **「开始直播」** → 允许摄像头/麦克风权限

---

## ⚙️ 跨服务调用流程（完整链路）

### 阶段1：建立连接
```
浏览器 → GET /ws/frontend → Gateway
  → SessionManager.createSession() → 生成 UUID
  → 返回 session_ack {sessionId}

Python AI → GET /ws/ai → Gateway
  → AIGateway.registerAINode()
  → 返回注册成功
```

### 阶段2：会话绑定
```
SessionManager 检测到有未分配AI的会话
  → AIGateway.assignSessionToAI()
  → 向AI发送 ai_assign {sessionId, config}
  → AI返回 ai_ready
  → 通知前端 AI_READY
```

### 阶段3：实时音频流处理
```
(1) 浏览器 AudioContext ScriptProcessor
    → 每 4096 samples (~93ms) 产生一个 Float32Array chunk
    → WSClient.sendAudioChunk() → Base64编码 → JSON

(2) FrontendGateway.onmessage()
    → 校验session存在 → SessionManager.updateActivity()
    → forwardToAI() → 转发到已绑定的AI节点WS

(3) Python ai_service._receive_loop()
    → 接收消息 → 放入 _processing_queue
    → _processing_loop() 异步取出
    → VoiceProcessor.decode_audio() (Base64→Float32)
    → VoiceProcessor.process_audio() (变声管线)
    → encode_audio() + extract_energy()
    → 结果放入 _send_queue

(4) AIGateway.handleProcessedAudio()
    → 通过sessionId路由到对应前端
    → FrontendGateway.sendToFrontend()

(5) 浏览器 WSClient.onProcessedAudio
    → AudioCapture.feedProcessedAudio()
    → 异步播放缓冲区排队 → destination输出
    → AudioCapture.onProcessedChunk 传递 energy
    → Avatar3D.setEnergy(energy) 驱动口型开合
```

### 阶段4：面部数据驱动
```
浏览器 FaceTracker (MediaPipe/模拟)
  → 产生 13维 BlendShape + headYaw/Pitch/Roll
  → Avatar3D.setBlendShapes() (本地直接驱动3D模型，<10ms)
  → setInterval(50ms) → WSClient.sendFaceData()
    → Gateway转发AI (供高级AI特征融合)
```

## 🎭 BlendShape 定义

虚拟形象支持以下混合形状，全程序化驱动，无需外部模型文件：

| Key | 类型 | 范围 | 说明 |
|-----|------|------|------|
| `mouthOpen` | mouth | 0~1 | 张嘴程度（发音时主要驱动） |
| `mouthSmile` | mouth | 0~1 | 嘴角上扬 |
| `mouthFrown` | mouth | 0~1 | 嘴角下垂 |
| `jawOpen` | mouth | 0~1 | 下颚张开 |
| `eyeBlinkLeft/Right` | eye | 0~1 | 眨眼（周期性+随机） |
| `eyeWideLeft/Right` | eye | 0~1 | 眼睛睁大 |
| `browUpLeft/Right` | brow | 0~1 | 眉毛上扬 |
| `headYaw/Pitch/Roll` | pose | -1~1 | 头部旋转 |

## 🎵 变声算法说明

`voice_processor.py` 实现完整的 DSP 管线：

```
输入Float32
  │
  ├─► 静音检测/归一化
  ├─► 音调偏移 (SOLA算法: 时域拉伸 + 重采样 = 不改变时长变调)
  ├─► 共振峰调整 (频域 bin 映射)
  ├─► 机器人声模式 (IFFT 相位置零)
  ├─► 多重回声 (4次延迟叠加+衰减)
  ├─► 合唱效果 (正弦LFO调制延迟线)
  ├─► Soft Clipping (软饱和限幅)
  └─► 输出归一化 + 能量RMS计算
```

## 🔧 API 端点

| 路径 | 方法 | 说明 |
|------|------|------|
| `/` | GET | 前端静态页面 |
| `/health` | GET | 服务健康检查（活动会话数） |
| `/api/sessions` | GET | 当前活跃会话列表 |
| `/api/config` | GET | 系统配置 |
| `/ws/frontend` | WS | 前端连接点 |
| `/ws/ai` | WS | AI节点连接点 |

## 📊 性能监控

前端面板实时显示：
- 音频包发送/接收计数（丢包检测）
- AI节点处理延迟（ms）
- 输入/输出/口型音量条
- 各模块连接状态（5色状态指示器）
- 运行时长

服务端日志输出AI节点统计。

## 🔐 安全与生产部署建议

1. 生产环境启用 HTTPS + WSS（避免 getUserMedia 限制）
2. 网关增加鉴权 Token（session建立时校验）
3. AI节点增加白名单绑定
4. 音频包添加端到端加密
5. 使用 Redis 替换内存 SessionManager 以支持集群

## 📝 已知限制

- MediaPipe FaceDetector 为可选，未加载时自动降级为模拟数据（不影响主功能）
- 当前变声算法基于纯SciPy DSP，如需更高质量可替换为 PyWorld / RVC / DDSP
- 虚拟形象为Three.js程序化建模，可替换为 glTF/GLB 模型加载以获得更精细效果

---

## 🎯 文件清单

| # | 文件 | 功能 | 行数级别 |
|---|------|------|---------|
| 1 | [gateway/src/index.js](gateway/src/index.js) | HTTP + WS 服务主入口 | ~130 |
| 2 | [gateway/src/SessionManager.js](gateway/src/SessionManager.js) | 会话管理：创建/清理/超时检测 | ~90 |
| 3 | [gateway/src/FrontendGateway.js](gateway/src/FrontendGateway.js) | 前端连接网关：消息路由+解析 | ~150 |
| 4 | [gateway/src/AIGateway.js](gateway/src/AIGateway.js) | AI节点网关：注册+分配+回传 | ~170 |
| 5 | [ai-service/src/ai_service.py](ai-service/src/ai_service.py) | Python WS客户端+异步处理管线 | ~240 |
| 6 | [ai-service/src/voice_processor.py](ai-service/src/voice_processor.py) | 变声DSP算法 | ~300 |
| 7 | [frontend/js/app.js](frontend/js/app.js) | 前端应用控制器 | ~330 |
| 8 | [frontend/js/ws_client.js](frontend/js/ws_client.js) | WebSocket客户端 | ~220 |
| 9 | [frontend/js/audio_capture.js](frontend/js/audio_capture.js) | 音频采集+播放 | ~200 |
| 10 | [frontend/js/video_capture.js](frontend/js/video_capture.js) | 摄像头采集 | ~70 |
| 11 | [frontend/js/face_tracker.js](frontend/js/face_tracker.js) | 面部追踪 | ~200 |
| 12 | [frontend/js/avatar3d.js](frontend/js/avatar3d.js) | Three.js 3D虚拟形象 | ~600 |
| 13 | [frontend/index.html](frontend/index.html) | UI结构 | ~150 |
| 14 | [frontend/css/style.css](frontend/css/style.css) | 样式+响应式 | ~580 |

共 **14 个核心文件**，覆盖完整的三模块跨服务调用链路。

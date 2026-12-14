# PostBridge V45 增量发布

## 1　发布前检查

在现有仓库中使用 Node.js 24。运行 `node scripts/check-public.mjs` 检查暂存区与提交历史。在 source 下运行 `npm ci`、`npm run typecheck` 和 `npm test`。禁止提交本机配置文件、登录凭据和用户上传的视频。

## 2　GitHub Pages

现有 main 分支推送后由 PostBridge Pages 工作流自动构建并发布。Actions 读取 Pages 的 base_path，使用 build:demo 构建在线版，站点为 https://fengrensz2022-lang.github.io/PostBridge/ 。不要在代码中写入密钥。跨域只允许该 Pages 来源访问指定接口，凭据仅由 Worker 持有。

## 3　Cloudflare

目标为 postbridge-live，绑定 DB 指向现有 postbridge-portfolio。保持生产绑定和计数不变。服务端优先读取 DEEPSEEK_API_KEY，兼容 AI_API_KEY，保留 TAVILY_API_KEY、AI_BASE_URL、AI_MODEL 和现有限流变量。未单独配置 PB_SESSION_SECRET 时，服务端以独立的用途标签派生 IP 哈希密钥。

仅在 Worker 或其前端资源变更时，从 source 运行 `npm run build:live`，进入 cloudflare 后执行 `.\node_modules\.bin\wrangler.cmd deploy --keep-vars`。核对绑定和来源预检。不要运行数据库初始化或密钥写入命令。

## 4　本地运行与独立服务

### 本地配置

- 原始 V45 私用包完整保留 Windows 启动脚本、原片和自托管检索服务。单独解压后按原说明运行「双击启动网页.bat」。原版会使用其原有的浏览器保存机制，勿把它用作公开站。可改用该包 source/.env.local 配置并清空旧浏览器密钥。
- 本部署源码也能在 source 下运行 `npm.cmd run dev`。通过终端的 localhost 地址访问。本地模型读取本机环境变量。不要将本地服务反向代理到公网。
- 本部署包内置压缩静音预览，和原片尺寸不同。本机载入时会整组选择可用版本。要使用原声或下载的 recipe.json，请在独立原版加载原素材。方案按文件名和字节数匹配，不能用同名压缩视频替代。两个网页均可添加本地 MP4、MOV、WebM，总计最多 20 段，单段最多 200 MiB，实际能否播放取决于浏览器编解码器。

| 位置 | 变量与用途 |
| --- | --- |
| 构建 | PB_MODE 由脚本设为 demo 或 live，未设置为 local。PB_BASE_PATH 只用于 Demo。NEXT_PUBLIC_PB_MODE、NEXT_PUBLIC_PB_BASE 自动生成，不能用于密钥。NEXT_TELEMETRY_DISABLED 可选。NODE_ENV 由 Next 设置 |
| 工具 | PB_TEST_BROWSER 可选，用于指定回归脚本的 Chromium 路径。WRANGLER_SEND_METRICS 可选 |
| 本地服务 | PORT 默认 3030，POSTBRIDGE_API_PORT 默认 8798。AI_API_KEY、AI_BASE_URL、AI_MODEL、TAVILY_API_KEY、TIKTOK_API_URL、SEARCH_DAILY_LIMIT 作用同上，本机可用回环地址 |
| 本地可选能力 | VISION_API_KEY、VISION_BASE_URL、VISION_MODEL 为原视觉配置。TIKTOK_CLIENT_KEY、TIKTOK_CLIENT_SECRET 为原发布预留项，本次未开通发布。TIKTOK_PYTHON 指向解释器。HTTP_PROXY、HTTPS_PROXY、http_proxy、https_proxy、TIKTOK_PROXY_URL 为可选网络配置 |
| 渲染节点 | MAKEMYCLIP_FFMPEG_PATH、FFPROBE_PATH 为可执行文件路径。POSTBRIDGE_ORIGIN 为任务 API 地址，RENDER_TOKEN 为双方一致的机密令牌，RENDER_WORKSPACE 为可写临时目录。随本地 dev 启动时自动注入地址和令牌 |

### 需要实时视频处理时

现有 Worker 仅提供搜索、拆解、改写及其配套接口。公开网页没有 /api/studio/* 任务服务。以下为独立运行路径及后续接入要求。

1. **独立检索服务**。可在自管主机使用原版 tiktok-api-server，安装 Node 和依赖，按其 README 运行，或在该目录执行 `docker compose up -d --build`。先确认本地接口可用，再通过受控 HTTPS 网关开放给 Worker，使用 TIKTOK_API_URL 指向网关。Worker 现有适配不转发访客 Cookie，不支持额外私有鉴权头。若网关要求鉴权，需要另行添加服务绑定或专用服务凭据。不要开放未经保护的第三方代理。请遵守数据源授权和使用规则。
2. **检索服务自身配置**。单独使用原包的 tiktok-api-server/.env.example，不要复制给 Worker。可用名称为 PORT、TIKTOK_ORIGIN、TIKTOK_REGION、TIKTOK_LANGUAGE、TIKTOK_BROWSER_LANGUAGE、TIKTOK_APP_ID、TIKTOK_APP_NAME、TIKTOK_DEVICE_PLATFORM、TIKTOK_TIMEOUT_MS、TIKTOK_MAX_RETRIES、TIKTOK_RETRY_BASE_DELAY_MS、TIKTOK_MIN_REQUEST_INTERVAL_MS、TIKTOK_MAX_CONCURRENT_REQUESTS、TIKTOK_RETRY_ON_THROTTLE、TIKTOK_THROTTLE_BACKOFF_BASE_MS、TIKTOK_TRANSPORT、TIKTOK_TLS_CLIENT、TIKTOK_HTTP2、TIKTOK_SESSION_TTL_MS、TIKTOK_SESSION_MAX_REQUESTS。
3. **FFmpeg、Kokoro 与转写**。在有持久磁盘的自管主机准备 Node 24、Python、FFmpeg、FFprobe。原版 Windows 包提供自然口播和转写依赖安装脚本。先让本地 Node API、TTS、faster-whisper 和渲染节点在同一私有环境中跑通。Kokoro 需要模型文件，启用 Edge 降级时口播文本可能传给外部语音服务。确认内容可以外发。
4. **单独启动渲染进程**。在已有兼容 Studio 任务 API 的前提下，进入 source/services/renderer，执行 `npm.cmd ci`，通过主机密钥管理配置上表地址和令牌，再执行 `npm.cmd start`。dev 已自动启动一个节点，不必重复运行。独立节点需要从原任务 API 获取任务和素材，不能把 POSTBRIDGE_ORIGIN 直接填成本次 Live 网址。
5. **后续云端接入**。需另建正式的鉴权任务 API，约束上传类型、时长和用户额度。建议使用私有 R2、短时签名上传与下载链接、任务队列和独立节点，再将 job_id、状态、失败原因及文件标识写入存储。接通前保持公开端为预生成预览。当前包无需 R2、Neon、Vercel 或 ChatGPT Sites 环境变量。

## 5　检查

确认两个站点的检索、拆解、二创与导出。查看 GitHub Actions 和 Worker 部署历史，按需恢复上一个已验证的代码版本，保留现有数据。

# PostBridge V45 部署指南 · Windows

先发 **GitHub Pages**，确认链接能在无痕窗口从头走到下载，再开 **Cloudflare Live**。两者独立，实时体验站未开通时，静态作品集仍可正常使用。本文以 Windows PowerShell 为例，命令使用 npm.cmd，避免脚本执行策略影响。

## 1　解压和检查

1. 解压 **PostBridge-V45-Pages-Cloudflare.zip**，进入能看见 README.md、source 和 scripts 的 PostBridge 文件夹。在资源管理器选择「查看 → 显示 → 隐藏的项目」，确认有 .github/workflows/pages.yml。将原本地版 PostBridge-v45-StudioTrial.zip 留在别处，勿上传原包或把两个目录合并。
2. 安装 [Node.js 24](https://nodejs.org/)、[Git for Windows](https://git-scm.com/download/win)。重开文件夹，点击地址栏，输入 powershell 并回车。以后提到「根目录」都从这里开始。
3. 依次运行下列命令。某一步报错时停在该步查看提示。

```powershell
node -v
git --version
cd source
npm.cmd ci
npm.cmd run typecheck
npm.cmd test
cd ..
```

4. 先检查 source/public 下的所有图片、视频和成片声音。公开仓库中的 source/demo-media/preview 和 source/cloudflare/luosifen-web.mp4 也可被下载。10 个网页预览来自你提供的实拍素材，已去音并压缩，成片有声音和试吃者正脸。只在确认允许公开时发布。体验码只保护 Live 的服务调用，不能保护静态文件。若有素材不能公开，先替换对应视频、海报、剪辑方案及两份成片再继续。
5. 不要在项目里放真实 .env、Cookie、个人原片或聊天记录。仓库根 .env.example 是变量索引，不能把值填进示例文件。不要复用在聊天、截图或历史仓库中出现过的密钥。

## 2　GitHub Pages 静态作品集

### 2.1 上传代码

1. 登录 [GitHub](https://github.com/new)，右上角「+ → New repository」。名称建议 PostBridge，选择可用 Pages 的仓库可见性。若公开，先完成上面的素材检查。不要勾选自动创建 README、.gitignore 或许可证。点击 Create repository。
2. 在新仓库复制 HTTPS 地址。返回本地根目录，执行以下命令。下面的「你的用户名」要替换为真实 GitHub 账号。Git 提示设置姓名和邮箱时，可在 GitHub 的 Settings → Emails 查看 noreply 地址并用于本仓库。使用 Git 推送整个目录，避免网页上传时遗漏隐藏配置或大视频。

```powershell
git init -b main
git add .
git status --short
node scripts/check-public.mjs
git commit -m "Publish PostBridge V45 portfolio"
node scripts/check-public.mjs
git remote add origin https://github.com/你的用户名/PostBridge.git
git push -u origin main
```

3. 首次推送按弹出的浏览器提示授权。若提示远程已有提交，请不要强推。检查目标仓库是否为空，避免覆盖原项目。扫描报错时只会显示路径，请先检查并处理命中项。扫描只覆盖 Git 索引和本地可见历史，不能替代人工审核。

### 2.2 启用自动部署

1. 仓库顶栏 Settings → Pages → Build and deployment → Source，选 **GitHub Actions**。无需选择 Jekyll 模板，无需为 Demo 添加任何 Secret。
2. 点顶栏 Actions → PostBridge Pages → Run workflow → main → Run workflow。若第一次 push 发生在启用 Pages 之前，可在启用后重跑。后续推送 main 会自动执行。
3. 查看 build、deploy 两项结果。流程从 Pages 读取实际 base_path，安装依赖、运行检查、构建，并仅发布 source/out。仓库级 Actions 需允许对应官方 actions 及 Pages 部署权限。
4. 回 Settings → Pages，点击 **Visit site**，复制实际 URL。项目站点一般形如 https://用户名.github.io/PostBridge/ 。将地址填入 README 和简历，保留末尾斜杠。自定义域名或更改仓库名后重跑构建。
5. 用无痕窗口访问。右上角显示 DEMO，无 API 入口。点首页拆解，选参考帖、应用创意、查看拍摄方案、打开剪辑时间线、载入 10 段示例、预览与下载。按 F12 → Network 刷新并走完流程，检查没有 /api/ 请求。手动点击外部原帖会打开第三方网站。

### 2.3 可选的本地预览和浏览器回归

有 Python 3 时，可先在根目录启动根路径的静态预览。不要双击 HTML 文件。

```powershell
cd source
npm.cmd run build:demo
py -m http.server 8080 --bind 127.0.0.1 --directory out
```

打开 http://127.0.0.1:8080/ 。另开根目录 PowerShell 运行下列可选检查。可将最后一个地址换成真实 Pages 地址。发布站应使用同一版成片。

```powershell
py -m pip install playwright
py -m playwright install chromium
py scripts/demo-smoke.py http://127.0.0.1:8080/
```

要模拟项目子路径，先设置 `$env:PB_BASE_PATH='/PostBridge'` 再执行构建，把 out 整个目录复制为静态服务器根目录下的 PostBridge 文件夹，访问 /PostBridge/ 。结束后运行 `Remove-Item Env:PB_BASE_PATH`。按 Ctrl+C 停止预览。不要同时运行本地开发与构建。

## 3　Cloudflare 实时体验

### 3.1 构建并登录

从根目录新开 PowerShell。此次直接用 Wrangler 部署 Worker + Static Assets，避免把 Live 作为纯静态 Pages 项目上传。GitHub 工作流只负责 Demo。

```powershell
cd source
npm.cmd ci
npm.cmd run build:live
cd cloudflare
npm.cmd ci
npx.cmd wrangler login
npx.cmd wrangler whoami
```

在浏览器中选注册好的 Cloudflare 账号 → Allow。检查 whoami 的账号是否正确。需要该账号能管理 Workers、静态资源、Secrets 和 D1。第一次使用 workers.dev 时，如控制台提示，进入 Workers & Pages 注册子域。若已有同名 Worker 或数据库，先把 wrangler.jsonc 的 name 或 database_name 改成独立名称，并同步替换以下命令中的名字。不要覆盖其他项目。

### 3.2 创建并绑定 D1

保持在 source/cloudflare 目录。执行一次创建命令。

```powershell
npx.cmd wrangler d1 create postbridge-portfolio
```

1. 创建完成后复制输出的 database_id。若工具询问自动追加绑定，选择不追加。此包已有绑定模板。
2. 用编辑器打开 source/cloudflare/wrangler.jsonc，把全零的 database_id 替换成刚才的 ID。保留 binding 为 DB，静态资源绑定为 ASSETS。确保 d1_databases 只有一条对应记录。ID 不是 API 密钥。
3. 执行迁移。确认提示中的账号和数据库名称后再同意。第一次部署会创建 pb_quota 和 metrics 两张表和索引。无需导入原线上数据库。

```powershell
npx.cmd wrangler d1 migrations apply postbridge-portfolio --remote
npx.cmd wrangler deploy --dry-run
npx.cmd wrangler deploy
```

该操作会把静态资产上传到公网。此时如未设置安全参数，受保护的 API 仍会拒绝调用。保存终端输出的 HTTPS 地址。以后只要执行过其他模式构建，必须先退回 source 重跑 `npm.cmd run build:live`，然后再从 cloudflare 执行 deploy。

### 3.3 给 Worker 设置密钥

进入 [Cloudflare 控制台](https://dash.cloudflare.com/) → Workers & Pages → postbridge-live → Settings → Variables and Secrets → Add。类型选 **Secret**，逐项填入下面的名称和对应值，保存并部署。可一次添加多项。不要把密钥放入明文 vars、构建变量、仓库或 README。也可以在 source/cloudflare 下使用以下命令逐一按提示输入，不把值写在命令行里。两种方式任选其一。

```powershell
npx.cmd wrangler secret put PB_SESSION_SECRET
npx.cmd wrangler secret put PB_ACCESS_CODE
npx.cmd wrangler secret put AI_API_KEY
npx.cmd wrangler secret put TAVILY_API_KEY
npx.cmd wrangler secret list
```

| Worker Secret | 如何设置 |
| --- | --- |
| PB_SESSION_SECRET | 必填，独立随机值至少 32 个字符。用密码管理器生成，不能和体验码相同，不给访客 |
| PB_ACCESS_CODE | 必填，12–128 个字符。建议随机生成 16 位以上，只私发给面试官 |
| AI_API_KEY | 爆款拆解与二创必填。填写与下列模型地址匹配的服务端 Key |
| TAVILY_API_KEY | 建议填写，第三方搜索不可用时补充检索。未开通则跳过该条命令 |
| TIKTOK_API_URL | 可选，自管检索服务的 HTTPS 基址。只接受可信地址，不拼接 Cookie、凭据或查询参数。需要时另执行 `npx.cmd wrangler secret put TIKTOK_API_URL` |

普通配置在 wrangler.jsonc 的 vars 修改后重新部署。变量值用字符串。

| 变量 | 初始值与含义 |
| --- | --- |
| AI_BASE_URL | https://api.deepseek.com ，只填服务基址。程序追加 /chat/completions |
| AI_MODEL | deepseek-flash。更换供应商时同时调整地址、模型名和对应 Secret |
| PB_PER_MINUTE | 8，同一 IP 每分钟的业务 POST 上限 |
| PB_SESSION_LIMIT | 20，每个已签名会话可发起的业务 POST 上限 |
| PB_GLOBAL_DAILY_LIMIT | 1000，每个 UTC 日全站外部请求尝试上限，含检索、图片、模型及重试 |
| PB_PAID_DAILY_LIMIT | 40，每个 UTC 日模型与 Tavily 合计请求上限，为全局上限的子集 |
| SEARCH_DAILY_LIMIT | 可选，原检索逻辑的附加限制，代码默认 24，可自行加入 vars。全站用量以 D1 计数为准 |

- 安全限制配成 0 会阻止对应新调用。已发出的请求不会被撤回。按请求计数无法精确限定金额，建议另在服务商后台设消费上限。每天北京时间 08:00 切换计数日。错误、重试也会占用次数，一次搜索可能调用多个外部接口。
- 解锁最多每 IP 每分钟 5 次，状态和图片读取合计 180 次。签名 Cookie 有效期 1 小时，线上为 HttpOnly、Secure、SameSite=Strict。体验码仅在输入解锁时提交，不写入浏览器持久存储。轮换 PB_ACCESS_CODE 或 PB_SESSION_SECRET 可使旧会话失效。D1 计数失败时暂停外部调用。
- wrangler login 使用本机登录授权。手动部署无需单独配置 CLOUDFLARE_API_TOKEN 或 CLOUDFLARE_ACCOUNT_ID，若改成无人值守的 CI 部署，只在受信任的 CI 环境配置这两项，勿交给前端或 Demo。
- 本地模拟 Worker 时，先在 source/cloudflare 将 .dev.vars.example 复制为 .dev.vars，填入临时值并删掉不使用的空项。执行 `npx.cmd wrangler d1 migrations apply postbridge-portfolio --local` 和 `npx.cmd wrangler dev --local`。打开输出的本机地址。本地数据库和远程数据库分离。若放入真实密钥，本地预览也可能产生实际费用。

### 3.4 上线核验

1. 无痕打开 Live 地址，输入错误码确认被拒，再输入正确码。进入后右上角只有退出体验，不需要访客配置 API。
2. 查询一道新菜，检查原帖链接与时间。数据源优先使用已配置的自托管服务，其次尝试 TikWM，必要时回退 Tavily。第三方结果和播放量可用性随地区及服务变化。没有可信计数则不补数。
3. 进入爆款拆解和二创，检查确有新文稿。F12 → Network 下检查 /api/search、/api/analyze-trends、/api/creation。浏览器只应请求同源 API，不应携带供应商 Authorization 或 X-PB-* 密钥请求头。不要分享含体验码或 Cookie 的网络记录。
4. 在 D1 控制台查看所选数据库。可运行 `SELECT COUNT(*) FROM metrics;`。只有带真实采集时间和播放量的返回才写快照。最近值需足够新，并有约 24 小时前的可比值才会计算增长。每日 UTC 03:17 清除过期计数及超过 7 天的历史。没有后台自动刷新第三方播放量。
5. 退出后刷新应回到体验码页。把实际 Live 地址填到 README，体验码私发。分享前检查是否仍有本地草稿或参考帖留在演示用浏览器中。

## 4　本地运行与独立服务

### 本地配置

- 原始 V45 私用包完整保留 Windows 启动脚本、原片和自托管检索服务。单独解压后按原说明运行「双击启动网页.bat」。原版会使用其原有的浏览器保存机制，勿把它用作公开站。可改用该包 source/.env.local 配置并清空旧浏览器密钥。
- 本部署源码也能在 source 下运行 `npm.cmd run dev`。在浏览器打开终端显示的 localhost 地址，右上角仍有设置按钮。通过弹窗输入的密钥仅保存在本机 Node 进程，页面刷新仍可用。重启服务需要重填，或提前把 source/.env.example 复制为 source/.env.local 并在私有文件中配置。不会自动读取旧版浏览器中保存的密钥。不要将本地服务反向代理到公网。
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

## 5　常见故障与回退

| 现象 | 处理 |
| --- | --- |
| Pages 白屏或资源 404 | 检查仓库 Pages 的 Source、工作流的 base_path、是否误上传了外层文件夹。检查仓库中是否包含 .github 和 MP4 实体文件 |
| Live 仍显示 DEMO 或出现配置按钮 | 停止访问这个版本，在 source 重建 build:live，再进入 cloudflare 部署。不要发布普通 build 的输出 |
| 401 / 403 | 检查码是否正确、是否过期和地址是否同源。不要用跨域前端直连 Worker |
| 429 | 查看该 IP、会话和当天外部调用次数。先让面试官使用 Demo，避免反复重试 |
| 503 | 核查 Secret 名、长度、DB 绑定、迁移和模型权限。单独检查第三方服务能否从云端访问 |
| 无播放量或媒体不可见 | 检查数据源与原帖可用性。不要将缺失指标当零，也不自动展示 Demo 数据冒充 Live |
| 暂停费用或旧码泄露 | 将 PB_GLOBAL_DAILY_LIMIT 和 PB_PAID_DAILY_LIMIT 改为 0 后重新部署，轮换泄露的 Secret。必要时在上游撤销 Key |
| 需要回退 | Pages 对问题提交使用 git revert 后推送 main。Worker 从控制台 Deployments 选择上一可用版本，单独核对 Secrets 和 D1 的兼容性。不要删除数据库 |

官方参考：[GitHub Pages 工作流](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) · [Workers Secrets](https://developers.cloudflare.com/workers/configuration/secrets/) · [D1 命令](https://developers.cloudflare.com/workers/wrangler/commands/d1/) · [静态资源](https://developers.cloudflare.com/workers/static-assets/) · [DeepSeek 模型](https://api-docs.deepseek.com/quick_start/pricing/)

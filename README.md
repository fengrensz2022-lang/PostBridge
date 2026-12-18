# PostBridge · 从 TikTok 热点到一条美食短片

中国美食创作者准备向海外观众介绍一道菜时，怎样判断什么值得讲，又怎样把选题变成能拍的镜头？PostBridge 把同主题样本、引用依据、跨文化改写和剪辑结果放进同一个工作流。基于 Creator Lab V45 增量开发。

## 体验入口（要开梯子才能预览！！！！）

[GitHub Pages](https://fengrensz2022-lang.github.io/PostBridge/) 和 [Cloudflare](https://postbridge-live.fengrensz2022.workers.dev/) 使用同一套 V45 页面和同一个 Worker。两个站点的浏览器草稿和视频各自保存在访问它们的浏览器中。

1. 搜索菜名，按可核验的 TikTok 原帖浏览。100、200 和 300 是检索上限，返回数量取决于来源、过滤和去重。
2. 从榜单前十条的标题和摘要提取借鉴依据，再从三套拍摄方案里选择一套带入跨文化二创。模型没有观看整段视频。请求失败时页面会显示错误。
3. 在「一键成片」选择老片出海或多素材剪辑，或点击螺蛳粉「测试效果」。示例使用随包镜头表和已录制的英文配音，在浏览器里重新合成。
4. 用支持 MediaRecorder 的 Chrome 或 Edge 在前台导出。自定义 Kokoro 配音首次需要从 Hugging Face 下载模型，网页会在本机执行合成。网络不通时可以关掉英文口播。编码格式由浏览器决定，优先 MP4。
5. 在同一标签页预览与下载。浏览器的站点存储中可能保留素材和成片，清除站点数据即可删除。AI 编排会发送素材说明和候选切点，不上传视频。

FFmpeg、Whisper 原帖转写和 Edge 云端音色需要本地 Node 版。网页未配置 TikTok 发布授权时，请下载成片后手动上传。仓库中的实拍素材和成片仅供展示，未授予转载或商用许可。

## 技术与目录

| 路径 | 职责 |
| --- | --- |
| source/app、components、lib | Next.js 16 静态导出、React 19、TypeScript、Tailwind。沿用 V45 页面、排序、引用、草稿及剪辑计划校验 |
| source/lib/portfolio.ts、public/case | 历史案例存档和示例素材，不用于填补在线搜索结果 |
| source/server/cloudflare.ts、live.ts | Worker 入口，来源白名单、IP 限流、D1 计数及历史快照。复用 V45 搜索、结构化拆解与改写核心 |
| source/cloudflare | Wrangler 配置、D1 迁移和适合静态托管的成片副本 |
| source/scripts、services/renderer | 本地 Node 服务、语音与转写脚本、FFmpeg 渲染节点 |
| .github/workflows/pages.yml、scripts | Pages 构建发布、提交扫描、浏览器回归检查 |

## 快速运行

使用 Node.js 24，在项目根目录打开终端。

```sh
cd source
npm ci
npm run typecheck
npm test
npm run dev
```

先停止开发进程，再选择一个发布目标。每次构建都会重写 source/out。Pages 在 Actions 中注入 `PB_BASE_PATH=/PostBridge` 后执行 `npm run build:demo`，Cloudflare 执行 `npm run build:live`。本地设置模块在两个发布目标中都被替换，访客无需输入服务密钥。

详见 [中文部署指南](DEPLOY.md) 和 [验证记录](TEST.md)。

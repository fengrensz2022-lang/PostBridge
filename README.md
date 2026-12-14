# PostBridge · 从 TikTok 热点到一条美食短片

中国美食创作者准备向海外观众介绍一道菜时，怎样判断什么值得讲，又怎样把选题变成能拍的镜头？PostBridge 把同主题样本、引用依据、跨文化改写和剪辑结果放进同一个工作流。基于 Creator Lab V45 增量开发。

## 体验入口

| 版本 | 入口 | 适用场景 |
| --- | --- | --- |
| GitHub Pages · Demo | 部署后把此格替换为 Pages 的 Visit site 地址 | 无需密钥，五步体验螺蛳粉案例 |
| Cloudflare · Live | 部署后把此格替换为 Wrangler 输出的 HTTPS 地址 | 私下领取体验码，换一道菜检索、拆解、改写 |
| 本机 Studio | 运行后打开 [localhost:3030](http://localhost:3030) | 自备素材、实际渲染、配音混音 |

当前交付的是源码，尚未向远程账号发布。可直接下载 [18 秒成片](source/public/case/luosifen.mp4) 与 [14 镜方案](source/public/case/recipe.json)。

## 一分钟体验

1. 在首页点「拆解爆款」，查看 3 条带近似播放量的螺蛳粉样本。展开历史检索记录可以回查另外一批存档。
2. 按总播放量排序，选择参考帖，查看分析依据。从 3 套创意中选一个角度带入跨文化二创。
3. 查看英文开场、拍摄清单、口播、发布文案与文化建议。试着只换开场，保留其他修改，再下载文稿。
4. 进入「一键成片」，点击「一键载入示例素材」，无需自备视频。可另选本地文件、调序、顺播。点击第 7 镜跳到成片第 6 秒，对照原素材和字幕。
5. 「预览与下载」可改标题、描述和话题并下载 MP4。不会替你发布到 TikTok。

## 数据与边界

- [历史检索](source/public/case/search-archive.json) 来自 V45 留存的 2026-11-27 10:53 北京时间检索记录，保留 59 条链接及语言，没有补填播放量。
- [案例快照](source/public/case/snapshot.json) 另取 3 条公开索引，2026-12-14 00:52 北京时间摘录，和前述存档重合 1 条。每条附来源。K 为近似数，索引更新时间不同，不能当作实时榜单、精确增量或 59 条里的前三名。
- Demo 依据公开文案整理了分析和英文方案。它们是预写内容，点击时不会调用模型。分镜创意与实拍素材独立于参考帖，未把标题推断为视频画面。选择外部来源链接会离开演示站。
- 两个网页版均展示同一份预生成作品，9 段入片，1 段备选。所选文件只在本页浏览器内预览，刷新后清空。换镜头、换文案或更换题材不会重渲染 MP4。需要重新剪辑时使用本地版。
- 实拍素材和成片仅供本作品集展示，未授予其他人转载或商用许可。公开前确认出镜、现场声音、配乐及素材授权。

## 技术与目录

| 路径 | 职责 |
| --- | --- |
| source/app、components、lib | Next.js 16 静态导出、React 19、TypeScript、Tailwind。沿用 V45 页面、排序、引用、草稿及剪辑计划校验 |
| source/lib/portfolio.ts、public/case | 静态数据、按角度切换方案、实拍预览、剪辑时间线与成片 |
| source/server/cloudflare.ts、live.ts | Worker 入口，同源白名单、体验码、D1 计数及历史快照。复用 V45 搜索、结构化拆解与改写核心 |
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

先停止开发进程，再选择一个发布目标。每次构建都会重写 source/out。Pages 执行 `npm run build:demo`，Cloudflare 执行 `npm run build:live`。本地设置模块在两个发布目标中都被替换，访客无需输入服务密钥。

详见 [中文部署指南](DEPLOY.md) 和 [验证记录](TEST.md)。

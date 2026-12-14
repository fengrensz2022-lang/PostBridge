# 本地渲染节点

主应用的 `npm run dev` 自动拉起 worker.mjs，由本机 FFmpeg / FFprobe 执行探测、裁切、字幕、拼接、混音与校验。单独启动时在此目录运行 `npm ci`，配置 POSTBRIDGE_ORIGIN 与双方一致的 RENDER_TOKEN，按需设置 RENDER_WORKSPACE、MAKEMYCLIP_FFMPEG_PATH、FFPROBE_PATH，运行 `npm start`。远端地址要求 HTTPS，本机可用 HTTP。口播依赖同源 TTS 服务。独立安装的 `npm run doctor` 用于可选 CLI 检查，实际剪辑由 worker.mjs 调用 FFmpeg。

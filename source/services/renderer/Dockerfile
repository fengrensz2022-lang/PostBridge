FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core fonts-noto-cjk && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY *.mjs faces.py ./
ENV MAKEMYCLIP_FFMPEG_PATH=/usr/bin/ffmpeg
USER node
CMD ["node","worker.mjs"]

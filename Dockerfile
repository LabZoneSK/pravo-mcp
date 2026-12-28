# HTTP server with the index inside. The index is as fresh as the image: rebuild without cache to refresh it.
FROM node:24-bookworm-slim
# unzip: the EU texts come as zip packages.
RUN apt-get update && apt-get install -y --no-install-recommends unzip && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
# Duties come from the released index (extracted by a local model); the build adds the current law on top.
ADD https://github.com/LabZoneSK/pravo-mcp/releases/download/v0.2.0/pravo.db.gz data/pravo.db.gz
COPY acts.json ./
COPY src src
COPY eval eval
# A failed download or a wrong citation fails the image, so the running version stays.
RUN gunzip data/pravo.db.gz && npm run build && node --no-warnings eval/citations.mjs && chown -R node:node data
USER node
ENV HOST=0.0.0.0 PORT=3000
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "--no-warnings", "src/http.mjs"]

FROM node:22-bookworm-slim
WORKDIR /opt/chroma
COPY package.json *.mjs ./
RUN apt-get update && apt-get install -y --no-install-recommends util-linux && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /data && chown -R node:node /data /opt/chroma
RUN mkdir -p /chroma-media && chown node:node /chroma-media
USER node
ENV NODE_ENV=production DATA_DIR=/data
CMD ["sh","-c","exec flock --nonblock --no-fork --conflict-exit-code 75 /data/worker.lock node worker.mjs --kernel-locked"]

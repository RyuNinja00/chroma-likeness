FROM node:22-bookworm-slim
WORKDIR /opt/chroma
COPY package.json *.mjs ./
RUN mkdir -p /data && chown -R node:node /data /opt/chroma
USER node
ENV NODE_ENV=production DATA_DIR=/data
CMD ["node","worker.mjs"]

FROM mcr.microsoft.com/playwright:v1.58.2-noble
WORKDIR /opt/chroma
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY *.mjs ./
RUN mkdir -p /data/profile && chown -R pwuser:pwuser /data /opt/chroma
USER pwuser
ENV NODE_ENV=production PROFILE_DIR=/data/profile
CMD ["node","worker.mjs"]

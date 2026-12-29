# From the repository root: docker build -f packages/mailbox/Dockerfile -t hatch-mailbox .
# Images by digest and every package by bun.lock: the same commit is the same server.
# oven/bun:1.3.10-debian
FROM oven/bun@sha256:367842b35abbdf23f39e23c71f3a08eee940ff2679a14e08a5afcf4a1436cd89 AS deps
WORKDIR /app
RUN echo '{"name":"hatch-root","private":true,"workspaces":["packages/*"]}' > package.json
COPY packages/mailbox/bun.lock bun.lock
COPY packages/mailbox/package.json packages/mailbox/package.json
RUN bun install --production --frozen-lockfile --ignore-scripts --linker hoisted

# node:24-bookworm-slim
FROM node@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY packages/mailbox/package.json package.json
COPY packages/mailbox/src src
RUN node -e "import('./src/server.js')" && mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 49737/udp
ENV NODE_ENV=production NODE_OPTIONS=--max-old-space-size=512
HEALTHCHECK --interval=30s --start-period=30s CMD node -e "fetch('http://127.0.0.1:' + (process.env.MAILBOX_HTTP_PORT || 8080) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "src/main.js"]

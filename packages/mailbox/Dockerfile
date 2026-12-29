# From the repository root: docker build -f packages/mailbox/Dockerfile -t hatch-mailbox .
FROM oven/bun:1.3-debian AS deps
WORKDIR /app
COPY packages/mailbox/package.json package.json
RUN bun install --production

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY packages/mailbox/package.json package.json
COPY packages/mailbox/src src
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 49737/udp
HEALTHCHECK --interval=30s --start-period=30s CMD node -e "fetch('http://127.0.0.1:' + (process.env.MAILBOX_HTTP_PORT || 8080) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "src/main.js"]

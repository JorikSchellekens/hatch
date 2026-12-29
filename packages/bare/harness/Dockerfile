# The world the sharing harness runs in: network namespaces and NATs inside one container (harness/run.sh).
FROM node:24-bookworm-slim
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends iproute2 iptables procps && rm -rf /var/lib/apt/lists/*
# The phones run in Bare, as on Android (the version of packages/bare/package.json).
RUN npm install -g --silent bare-runtime-linux-$(node -p process.arch)@1.40.0

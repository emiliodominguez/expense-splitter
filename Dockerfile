FROM node:26.12.1-bookworm-slim AS build
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc .node-version ./
COPY scripts/check-runtime.mjs scripts/
RUN npm install -g "pnpm@$(node -p 'require("./package.json").engines.pnpm')" && pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

# The server bundle inlines its dependencies, so the image holds Node and the build output: no node_modules.
FROM node:26.12.1-bookworm-slim
ENV NODE_ENV=production PORT=3000 AMIGASTOS_DATABASE=/data/amigastos.sqlite AMIGASTOS_WEB_DIR=/app/out/web
WORKDIR /app
COPY --from=build /app/out ./out
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
CMD ["node", "--enable-source-maps", "out/server/main.js"]

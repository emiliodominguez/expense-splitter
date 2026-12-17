FROM node:26.15.0-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .pnpmfile.cjs ./
RUN npm install -g "$(node -p 'require("./package.json").packageManager')" && pnpm install --frozen-lockfile
COPY . .
RUN pnpm build && pnpm prune --prod

FROM node:26.15.0-bookworm-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 DATABASE_URL=file:/data/amigastos.db
WORKDIR /app
COPY --from=build /app/package.json /app/next.config.ts /app/tsconfig.json ./
COPY --from=build /app/node_modules ./node_modules
# Next.js writes its cache under .next at runtime.
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build /app/public ./public
# Migrations are applied from disk at startup (instrumentation.ts).
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/scripts/snapshot.mjs ./scripts/
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
CMD ["node_modules/.bin/next", "start"]

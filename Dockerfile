FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@11.15.1 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY tools/patch-preview/package.json ./tools/patch-preview/package.json
RUN pnpm install --filter yacht-club --frozen-lockfile --ignore-scripts
COPY vite.config.ts vite.worker.config.ts vite.offline.config.ts tsconfig.json next.config.ts ./
# The dev-only Vite plugin is imported by config; fixture keys/data are excluded.
COPY scripts/testing/local-signin-plugin.ts ./scripts/testing/local-signin-plugin.ts
COPY scripts/testing/dev-passkeys.ts ./scripts/testing/dev-passkeys.ts
COPY scripts/testing/verify-worker-bundle.mjs ./scripts/testing/verify-worker-bundle.mjs
COPY scripts/build-pwa.mjs scripts/pwa-service-worker.mjs ./scripts/
COPY app ./app
COPY packages ./packages
COPY public ./public
RUN pnpm run build

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /app/dist/standalone ./
COPY --from=build --chown=node:node /app/dist/worker ./dist/worker
COPY --chown=node:node scripts/start-server.mjs ./scripts/start-server.mjs
COPY --chown=node:node scripts/operations/encrypted-sqlite-backup.ts ./operations/encrypted-sqlite-backup.ts
# Public assets must also be readable when an operator selects a non-root UID
# matching their mounted data directory. No private data enters this image.
RUN chmod -R a+rX /app/dist/client
USER node
EXPOSE 3000
CMD ["node", "scripts/start-server.mjs"]

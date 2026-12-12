FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY app app
COPY db db
COPY lib lib
COPY vps vps
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
RUN install -d -m 700 -o node -g node /app/state/data
COPY --from=build /app/dist/server.mjs dist/server.mjs
COPY public public
COPY drizzle drizzle
COPY licenses licenses
COPY vps/backup.mjs vps/backup.mjs
USER node
ENV HOST=0.0.0.0 NODE_ENV=production DATABASE_PATH=/app/state/data/night-roost.sqlite
EXPOSE 3000
CMD ["node", "dist/server.mjs"]

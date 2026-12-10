FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig*.json drizzle.config.ts ./
COPY drizzle ./drizzle
COPY src ./src
RUN npm run build

ENV NODE_ENV=production
USER node
EXPOSE 8080
CMD ["node", "dist/server.js"]

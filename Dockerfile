FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && cp server/collectors/probe.sh dist-server/collectors/probe.sh

FROM node:22-alpine
WORKDIR /app
RUN apk add --no-cache openssh-client coreutils procps
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8787
ENV DEMO_MODE=true
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-server ./dist-server
COPY --from=build /app/config.example.yaml ./config.example.yaml
EXPOSE 8787
CMD ["node", "dist-server/index.js"]

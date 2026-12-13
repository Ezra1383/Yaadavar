# Yaadavar portal – image for the test server (docker-compose.yml) or any Docker host.
FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

# Dependencies first, so code changes don't reinstall them. mongodb-memory-server (optional) is
# left out: in Docker the portal always talks to the MongoDB container.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional && npm cache clean --force

COPY server ./server
COPY shared ./shared
COPY public ./public

USER node
EXPOSE 3000

# /api/health answers 503 when MongoDB is unreachable.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/index.js"]

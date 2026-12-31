FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma
RUN npm ci
COPY . .
RUN npm run build && mkdir -p storage && chown -R node:node storage
USER node
EXPOSE 3001
CMD ["sh", "-c", "npm run migrate && npm run seed && npm start"]

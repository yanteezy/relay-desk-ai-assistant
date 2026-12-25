FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && mkdir data && chown node:node data
COPY server.js integrations.js vault.js ./
COPY public ./public
USER node
ENV HOST=0.0.0.0
EXPOSE 3000
CMD ["node","server.js"]
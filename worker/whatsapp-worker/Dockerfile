FROM node:22-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY src ./src
ENV SESSION_DIR=/data/sessions
VOLUME ["/data"]
EXPOSE 8787
CMD ["node", "src/index.mjs"]

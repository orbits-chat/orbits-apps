FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
ENV DATA_DIR=/data NODE_ENV=production
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
CMD ["node", "--no-warnings", "src/main.mjs"]

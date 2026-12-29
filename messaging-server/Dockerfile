FROM node:20-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

COPY --chown=node:node . .
RUN chown -R node:node /app

EXPOSE 8080

ENV PORT=8080 \
    NODE_ENV=production

USER node

CMD ["node", "index.js"]

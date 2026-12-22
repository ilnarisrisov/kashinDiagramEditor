FROM node:24-alpine
WORKDIR /workspace
RUN apk add --no-cache openssl
COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
RUN npm ci
COPY apps/api ./apps/api
WORKDIR /workspace/apps/api
RUN npx prisma generate --schema prisma/schema.prisma
EXPOSE 3000
CMD ["npm", "run", "start:dev"]

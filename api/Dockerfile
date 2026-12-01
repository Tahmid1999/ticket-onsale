# One image for the API and the worker; compose picks the entry point.
FROM node:22-slim AS build
WORKDIR /app
# openssl: Prisma's query engine looks for it at generate time.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
# The prisma folder comes before npm ci because postinstall runs `prisma generate`.
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build

FROM node:22-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
# devDependencies stay: `npm run migrate` needs the prisma CLI and the first-deploy
# seed runs from the compiled output, so nothing else needs ts-node.
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY prisma ./prisma
USER node
EXPOSE 4130
CMD ["node", "dist/main"]

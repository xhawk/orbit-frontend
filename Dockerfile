# ---- Build stage ----
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json ./
COPY . .

# ---- Run stage ----
FROM node:20-alpine AS run
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app /app
EXPOSE 8080
USER node
CMD ["node", "server.js"]

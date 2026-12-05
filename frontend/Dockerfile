# syntax=docker/dockerfile:1
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS dev
COPY . .
EXPOSE 5173
# node_modules is a named volume in compose: sync it with the lockfile on every start
CMD ["sh", "-c", "npm install --no-audit --no-fund && npm run dev -- --host 0.0.0.0"]

FROM deps AS build
COPY . .
RUN npm run build

# Production: nginx with the built app; its config comes from infra/nginx
# (compose passes it as the "nginx-config" build context)
FROM nginx:1.27-alpine AS prod
COPY --from=nginx-config default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=nginx-config proxy.conf security-headers.conf /etc/nginx/snippets/
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80 443

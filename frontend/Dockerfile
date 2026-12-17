# syntax=docker/dockerfile:1
FROM node:22-slim AS builder

WORKDIR /build

# Copy package files for dependency installation
COPY package.json package-lock.json ./

# Install dependencies
RUN npm ci

# Copy source files
COPY . .

# Build production assets
RUN npm run build

# Production stage with nginx
FROM nginx:alpine AS production

# Copy built assets to nginx html directory
COPY --from=builder /build/dist /usr/share/nginx/html

# Copy nginx configuration
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]

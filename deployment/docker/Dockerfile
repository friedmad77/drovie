# Multi-stage build for production-ready React app
FROM node:20-alpine3.20 AS build

# Set working directory
WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies (including dev dependencies for build)
RUN npm ci

# Copy source code
COPY . .

# Add build timestamp for cache busting
ARG BUILD_DATE
ENV BUILD_DATE=${BUILD_DATE}

# Build the application
RUN npm run build

# Production stage with nginx
FROM nginx:alpine3.20 AS production

# Install curl for healthchecks and update packages for security
RUN apk --no-cache upgrade && \
    apk --no-cache add curl

# Copy built assets from build stage
COPY --from=build /app/dist /usr/share/nginx/html

# Copy custom nginx configuration
COPY deployment/nginx/nginx.conf /etc/nginx/conf.d/default.conf

# Expose port 80
EXPOSE 80

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD curl -f http://localhost/ || exit 1

# Start nginx
CMD ["nginx", "-g", "daemon off;"]
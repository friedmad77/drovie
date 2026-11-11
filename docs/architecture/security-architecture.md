# Security Guidelines

## Environment Variables

### TMDB API Key
- **File**: `.env` (git-ignored for security)
- **Format**: 32-character hexadecimal string
- **Permissions**: 600 (owner read/write only)
- **Source**: https://www.themoviedb.org/settings/api

### Secure Setup
1. Use `./setup-env.sh` to configure environment securely
2. Never commit `.env` files to version control
3. Use `./deploy.sh` for validated deployments

## Database Security
- PostgreSQL runs in isolated Docker container
- Default credentials are for local development only
- For production: use strong passwords and restrict network access

## API Security
- TMDB API key is server-side only (not exposed to frontend)
- CORS configured for local development
- Error messages sanitized in production build

## Container Security
- Non-root user in production containers
- Health checks configured for all services
- Resource limits can be added to docker-compose.yml

## Best Practices
- Keep Docker images updated
- Monitor logs for suspicious activity
- Use HTTPS in production
- Implement rate limiting for production deployments
# Local Development Setup

This guide covers the **hybrid development environment** for fastest iteration and testing.

## Quick Start

### 1. Copy Environment Configuration
```bash
# Copy your API keys to the local backend environment
cp .env backend/.env.local

# Edit the local config to use localhost database
nano backend/.env.local
```

### 2. Start Development Environment
```bash
# Option A: All-in-one script (recommended)
./tools/development/dev-local.sh

# Option B: Manual startup (3 terminals)
npm run dev:db          # Terminal 1: Start PostgreSQL
cd backend && npm run dev  # Terminal 2: Start backend API
npm run dev             # Terminal 3: Start frontend
```

### 3. Access Your Application
- **Frontend**: http://localhost:3000/
- **Backend API**: http://localhost:3001
- **Database**: localhost:5432

## Development Workflow

### Making Changes
- **Frontend changes**: Auto-reload in ~200ms
- **Backend changes**: Auto-restart in ~1-2 seconds
- **Database**: Persistent data across restarts

### Testing Changes
1. Make your code changes
2. Save files (auto-reload triggers)
3. Test in browser at http://localhost:3000/
4. To contribute the change, run the tests and open a pull request (see [CONTRIBUTING.md](../../.github/CONTRIBUTING.md)). Running Drovie for real uses the published image, not a source build: see [Upgrading](../self-hosting/upgrading.md).

### Stopping Development
```bash
# If using tools/development/dev-local.sh
Ctrl+C  # Automatically cleans up all services

# If using manual commands
npm run dev:stop  # Stop database
# Ctrl+C in backend and frontend terminals
```

## Environment Configuration

### Backend (.env.local)
```bash
# Database (Docker PostgreSQL)
DB_HOST=localhost
DB_NAME=plex_requests
DB_USER=plex_user
DB_PASSWORD=plex_password
DB_PORT=5432

# API Keys (copy from main .env)
TMDB_API_KEY=your_actual_tmdb_key
OMDB_API_KEY=your_actual_omdb_key
PLEX_SERVER_URL=http://your.plex.server:32400
PLEX_TOKEN=your_actual_plex_token
```

## Troubleshooting

### Database Issues
```bash
# Reset database completely
npm run dev:stop
docker-compose -f docker-compose.local.yml down -v
npm run dev:db
```

### Port Conflicts
- Frontend: Change port in `vite.config.ts` server.port
- Backend: Change PORT in `backend/.env.local`
- Database: Change port mapping in `docker-compose.local.yml`

### Backend Not Starting
```bash
# Check if environment is configured
cat backend/.env.local

# Install dependencies
cd backend && npm install

# Check for TypeScript errors
cd backend && npm run build
```

## Architecture

This hybrid setup provides:
- **Database**: Docker PostgreSQL (persistent, isolated)
- **Backend**: Native Node.js process (fastest reload)
- **Frontend**: Native Vite dev server (instant HMR)

Benefits:
- ⚡ **Sub-second hot reload** for frontend
- 🔄 **Instant restart** for backend changes  
- 💾 **Persistent database** with real data
- 🐛 **Full IDE debugging** support
- 🚀 **No Docker build overhead** during development

## Production Deployment

When ready to deploy:
```bash
./deploy-prod.sh  # Deploys to production with Docker
```

The hybrid development environment is completely separate from production deployment.
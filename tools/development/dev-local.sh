#!/bin/bash

# Plex Request App - Local Hybrid Development Setup
# Runs database in Docker, frontend and backend natively for fastest iteration

set -e

# Run from the repo root wherever this is called from.
cd "$(dirname "$0")/../.."

echo "🚀 Plex Request App - Local Hybrid Development"
echo "=============================================="
echo

# Check if .env.local exists in backend
if [ ! -f "backend/.env.local" ]; then
    echo "❌ No backend/.env.local file found."
    echo "📝 Create from template: cp backend/.env.example backend/.env.local"
    echo "   Required: JWT_SECRET and database settings"
    echo "   API keys (TMDB, etc.) can be configured via Admin Settings UI"
    exit 1
fi

# Check if JWT_SECRET is configured (required for app to start)
if ! grep -q "JWT_SECRET=" backend/.env.local || grep -q "JWT_SECRET=your_jwt_secret" backend/.env.local; then
    echo "❌ JWT_SECRET not configured in backend/.env.local"
    echo "📝 Generate one with: openssl rand -base64 32"
    exit 1
fi

# Note: API keys (TMDB, OMDB, Jackett, Trakt) are now stored in the database
# and configured via Admin Settings UI. Environment variables are optional fallbacks.

echo "✅ Local environment configuration validated"
echo

# Check for existing volumes and offer migration
CURRENT_VOLUME="plex-request-local_postgres_local_data"
OLD_VOLUME="plex-request_postgres_local_data"

if docker volume inspect "$OLD_VOLUME" >/dev/null 2>&1 && ! docker volume inspect "$CURRENT_VOLUME" >/dev/null 2>&1; then
    echo "🔍 Detected existing database volume from previous setup"
    echo "   Old volume: $OLD_VOLUME"
    echo "   New volume: $CURRENT_VOLUME (will be created)"
    echo
    read -p "Would you like to migrate your existing data? (y/n) " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        echo "📦 Creating new volume and migrating data..."
        docker volume create "$CURRENT_VOLUME"
        docker run --rm -v "$OLD_VOLUME:/source" -v "$CURRENT_VOLUME:/dest" alpine sh -c "cp -a /source/. /dest/"
        echo "✅ Data migration complete"
    fi
elif docker volume inspect "$CURRENT_VOLUME" >/dev/null 2>&1; then
    echo "📦 Using existing database volume: $CURRENT_VOLUME"
fi

# Function to cleanup on exit
cleanup() {
    echo
    echo "🛑 Stopping development environment..."
    # Use stop instead of down to preserve containers and data
    docker-compose -f deployment/docker/docker-compose.local.yml stop
    # Kill background processes
    pkill -f "tsx watch src/index.ts" || true
    pkill -f "vite" || true
    echo "✅ Cleanup complete (containers stopped, data preserved)"
}

# Set trap to cleanup on script exit
trap cleanup EXIT INT TERM

echo "🐘 Starting local development services (PostgreSQL + Jackett)..."
# Check if containers already exist
if docker ps -a | grep -q "plex-request-db-local"; then
    echo "📦 Containers already exist, starting them..."
    docker-compose -f deployment/docker/docker-compose.local.yml start postgres jackett
else
    echo "📦 Creating and starting new containers..."
    docker-compose -f deployment/docker/docker-compose.local.yml up -d postgres jackett
fi

echo "⏳ Waiting for services to be ready..."

# Wait for database with retry logic
echo -n "🐘 Database: "
for i in {1..30}; do
    if docker-compose -f deployment/docker/docker-compose.local.yml exec -T postgres pg_isready -U plex_user -d plex_requests > /dev/null 2>&1; then
        echo "✅ Ready"

        # Check if database has data
        REQUEST_COUNT=$(docker exec plex-request-db-local psql -U plex_user -d plex_requests -t -c "SELECT COUNT(*) FROM requests" 2>/dev/null || echo "0")
        REQUEST_COUNT=$(echo $REQUEST_COUNT | tr -d ' ')
        if [ "$REQUEST_COUNT" -gt 0 ]; then
            echo "   📊 Database contains $REQUEST_COUNT existing requests"
        fi
        break
    fi
    if [ $i -eq 30 ]; then
        echo "❌ Failed to start after 30 attempts"
        exit 1
    fi
    echo -n "."
    sleep 1
done

# Wait for Jackett with retry logic
echo -n "🌊 Jackett: "
for i in {1..20}; do
    if curl -s -o /dev/null -w "%{http_code}" http://localhost:9117 2>/dev/null | grep -q "200\|301\|302"; then
        echo "✅ Ready (http://localhost:9117)"
        break
    fi
    if [ $i -eq 20 ]; then
        echo "⚠️  Taking longer than expected (will be available at http://localhost:9117)"
        break
    fi
    echo -n "."
    sleep 2
done

echo
echo "🚀 Starting backend API server..."
(cd backend && npm run dev) &
BACKEND_PID=$!

# Wait for backend to be ready
echo -n "⚡ Backend: "
for i in {1..30}; do
    if curl -s -o /dev/null -w "%{http_code}" http://localhost:3001/health 2>/dev/null | grep -q "200\|404"; then
        echo "✅ Ready (http://localhost:3001)"
        break
    fi
    if [ $i -eq 30 ]; then
        echo "❌ Failed to start after 30 attempts"
        echo "🔍 Check backend logs: cd backend && npm run dev"
        exit 1
    fi
    echo -n "."
    sleep 2
done

echo
echo "🌐 Starting frontend development server..."
npm run dev &
FRONTEND_PID=$!

echo
echo "🎉 Local Hybrid Development Environment"
echo "======================================"
echo "✅ Database:  Running in Docker (localhost:5432)"
echo "✅ Jackett:   Running in Docker (localhost:9117)"
echo "✅ Backend:   Native process with hot reload (localhost:3001)"
echo "✅ Frontend:  Native Vite with hot reload (localhost:3000/plex/)"
echo
echo "🌐 Access URLs:"
echo "Frontend:    http://localhost:3000/plex/"
echo "Backend API: http://localhost:3001"
echo "Database:    localhost:5432"
echo "Jackett:     http://localhost:9117"
echo
echo "📊 Development Commands:"
echo "Stop services:        Ctrl+C (preserves data)"
echo "View logs:            docker-compose -f deployment/docker/docker-compose.local.yml logs"
echo "Connect to DB:        docker exec -it plex-request-db-local psql -U plex_user -d plex_requests"
echo "Remove containers:    docker-compose -f deployment/docker/docker-compose.local.yml down"
echo "Remove data & reset:  docker-compose -f deployment/docker/docker-compose.local.yml down -v"
echo "Jackett logs:         docker-compose -f deployment/docker/docker-compose.local.yml logs jackett"
echo
echo "✨ Ready for development! Frontend and backend will auto-reload on changes."
echo "   Press Ctrl+C to stop all services (data will be preserved)."
echo
echo "🔧 Next Steps:"
echo "1. Configure API keys in Admin Settings: http://localhost:3000/plex/settings"
echo "   - TMDB API Key (required for movie search)"
echo "   - Plex Server URL and Token"
echo "   - Jackett API Key (for torrent search)"
echo "2. Configure Jackett indexers at http://localhost:9117"
echo "   OR copy production config: ./tools/maintenance/copy-jackett-config.sh"

# Wait for processes
wait
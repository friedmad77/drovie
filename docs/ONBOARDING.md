# Developer Onboarding Checklist

## Overview

This checklist ensures new developers can successfully set up and contribute to the Plex Request application. Follow each step sequentially for a smooth onboarding experience.

## Prerequisites Checklist

### Development Environment
- [ ] **Node.js 18+** installed (`node --version`)
- [ ] **npm 8+** installed (`npm --version`)
- [ ] **Docker Desktop** installed and running
- [ ] **Git** configured with name and email
- [ ] **Code editor** with TypeScript support (VS Code recommended)
- [ ] **Terminal access** (bash/zsh recommended)

### Account Setup
- [ ] **GitHub access** to repository
- [ ] **Linear account** for issue tracking (optional but recommended)
- [ ] **TMDB account** for API key (https://themoviedb.org/settings/api)
- [ ] **OMDb account** for API key (http://www.omdbapi.com/apikey.aspx) - optional

### Development Tools (Recommended)
- [ ] **Docker Compose** (included with Docker Desktop)
- [ ] **PostgreSQL client** (TablePlus, pgAdmin, or CLI)
- [ ] **API testing tool** (Postman, Insomnia, or VS Code REST Client)
- [ ] **Browser dev tools** familiar

## Repository Setup

### 1. Clone and Initial Setup
```bash
# Clone repository
git clone <repository-url>
cd plex-request

# Verify project structure
ls -la
# Should see: src/, backend/, public/, assets/, security/, etc.
```

### 2. Environment Configuration
```bash
# Run interactive environment setup
./setup-env.sh

# Verify .env file created
ls -la .env
# Should have 600 permissions and contain TMDB_API_KEY
```

### 3. Dependencies Installation
```bash
# Install frontend dependencies
npm install

# Install backend dependencies
cd backend
npm install
cd ..

# Verify installations
npm list --depth=0
cd backend && npm list --depth=0 && cd ..
```

## Local Development Setup

### 4. Docker Services
```bash
# Start local development services (PostgreSQL + Jackett)
docker-compose -f deployment/docker/docker-compose.local.yml up -d

# Verify services running
docker-compose -f deployment/docker/docker-compose.local.yml ps
# Should show: plex-request-db-local (healthy), plex-request-jackett-local (healthy)

# Check logs if needed
docker-compose -f deployment/docker/docker-compose.local.yml logs -f
```

### 5. Database Setup
```bash
# Database setup is automatic when starting backend
# Migrations run automatically during development

# Verify database connection (optional)
docker exec plex-request-db-local psql -U plex_user -d plex_requests -c "\dt"
# Should show tables: audit_logs, movie_requests, pgmigrations, etc.
```

### 6. Development Servers

**IMPORTANT: Start these in separate terminal windows/tabs**

```bash
# Terminal 1: Backend Development Server
cd backend
npm run dev
# Should start on http://localhost:3001
# Wait for "Server running on port 3001" message

# Terminal 2: Frontend Development Server
npm run dev
# Should start on http://localhost:3000
# Wait for "Local: http://localhost:3000/plex/" message
```

### 7. Verify Setup
- [ ] **Frontend accessible**: http://localhost:3000/plex/
- [ ] **Backend health check**: http://localhost:3001/health
- [ ] **Login functionality** works (create test account)
- [ ] **Movie search** returns results
- [ ] **Request creation** works
- [ ] **Admin features** accessible (if admin account)

## Development Workflow

### 8. Code Quality Tools
```bash
# Frontend linting
npm run lint
# Should pass with minimal warnings

# Backend linting
cd backend
npm run lint
cd ..

# TypeScript compilation
npm run build
cd backend && npm run build && cd ..
# Both should build without errors
```

### 9. Testing
```bash
# Frontend tests
npm test
# Should pass all tests (~47 tests)

# Backend tests
cd backend
npm test
# Should pass all tests (~292 tests)

# Test coverage (optional)
npm run test:coverage
cd backend && npm run test:coverage && cd ..
```

### 10. Git Workflow
```bash
# Create feature branch
git checkout -b feature/your-feature-name

# Make changes and commit
git add .
git commit -m "feat: your feature description"

# Push and create PR
git push origin feature/your-feature-name
# Create PR through GitHub interface
```

## Architecture Understanding

### 11. Project Structure Knowledge
- [ ] **Frontend**: React 18 + TypeScript + Vite in `/src/`
- [ ] **Backend**: Express.js + TypeScript in `/backend/src/`
- [ ] **Database**: PostgreSQL with migrations in `/backend/src/db/migrations/`
- [ ] **Assets**: Organized in `/assets/` with symlink from `/public/static/`
- [ ] **Security**: Documentation in `/security/` directory
- [ ] **Tools**: Development utilities in `/tools/` directory

### 12. Key Concepts
- [ ] **Request Flow**: Search → Request → Admin Review → Status Updates
- [ ] **Authentication**: JWT-based with refresh tokens
- [ ] **API Integration**: TMDB for movies, OMDb for ratings, Jackett for torrents
- [ ] **Audit Logging**: Comprehensive user activity tracking
- [ ] **Migration System**: Unified migration runner with automatic execution

### 13. Development Patterns
- [ ] **Component Structure**: Feature-based organization in `/src/features/`
- [ ] **State Management**: React Context for global state
- [ ] **API Layer**: Axios-based services in `/src/shared/services/`
- [ ] **Type Safety**: Comprehensive TypeScript throughout
- [ ] **Error Handling**: Consistent error boundaries and logging

## Production Understanding

### 14. Deployment Architecture
- [ ] **Local Development**: localhost:3000 (frontend), localhost:3001 (backend)
- [ ] **Production Server**: your-server.local with Docker Compose
- [ ] **Public Access**: http://your-domain.com/plex/
- [ ] **CI/CD**: GitHub Actions with self-hosted runner
- [ ] **Database**: PostgreSQL with persistent volumes

### 15. Deployment Process
- [ ] **Automatic Deployment**: Pushes to `main` trigger GitHub Actions
- [ ] **Manual Deployment**: `./deploy-git.sh` for direct deployment
- [ ] **Health Checks**: Automatic verification after deployment
- [ ] **Migration Safety**: Automatic migration execution with rollback

## Security and Best Practices

### 16. Security Awareness
- [ ] **Environment Variables**: Never commit API keys or secrets
- [ ] **Input Validation**: Frontend and backend validation patterns
- [ ] **Authentication**: JWT token handling and refresh logic
- [ ] **Audit Logging**: Understanding what gets logged and why
- [ ] **Data Protection**: GDPR compliance and privacy considerations

### 17. Code Quality Standards
- [ ] **ESLint Rules**: Follow existing linting configuration
- [ ] **TypeScript**: Strict type checking enabled
- [ ] **Testing**: Write tests for new features
- [ ] **Documentation**: Update relevant documentation
- [ ] **Performance**: Consider performance implications

## Troubleshooting

### Common Issues and Solutions

#### Development Server Issues
```bash
# Backend won't start - check database connection
docker-compose -f docker-compose.local.yml ps
docker-compose -f docker-compose.local.yml up -d

# Frontend build errors - clear cache
rm -rf node_modules/.vite
npm run dev

# Port conflicts - kill existing processes
lsof -ti:3000 | xargs kill -9
lsof -ti:3001 | xargs kill -9
```

#### Database Issues
```bash
# Reset development database (DESTRUCTIVE)
docker-compose -f deployment/docker/docker-compose.local.yml down -v
docker-compose -f deployment/docker/docker-compose.local.yml up -d

# Check migration status
cd backend && npm run migrate:status

# Manual database access
docker exec -it plex-request-db-local psql -U plex_user -d plex_requests
```

#### API Issues
```bash
# Test TMDB API key
curl "https://api.themoviedb.org/3/movie/550?api_key=YOUR_API_KEY"

# Check backend health
curl http://localhost:3001/health

# Verify environment variables
cd backend && npm run dev
# Check console output for environment validation
```

## Resources and Documentation

### 18. Essential Reading
- [ ] **Main Documentation**: `/CLAUDE.md` - Project overview and commands
- [ ] **Frontend Architecture**: `/src/CLAUDE.md` - React patterns and components
- [ ] **Backend Architecture**: `/backend/src/CLAUDE.md` - API and services
- [ ] **Security Framework**: `/security/README.md` - Security policies and logging
- [ ] **Asset Management**: `/assets/README.md` - Asset organization

### 19. External Resources
- [ ] **React Documentation**: https://react.dev/
- [ ] **TypeScript Handbook**: https://www.typescriptlang.org/docs/
- [ ] **TMDB API Docs**: https://developers.themoviedb.org/3
- [ ] **Tailwind CSS**: https://tailwindcss.com/docs
- [ ] **Vite Documentation**: https://vitejs.dev/guide/

### 20. Team Communication
- [ ] **Linear Issues**: Project tracking and feature requests
- [ ] **GitHub PRs**: Code review process
- [ ] **Documentation Updates**: Keep CLAUDE.md files current
- [ ] **Security Awareness**: Follow security guidelines
- [ ] **Testing Standards**: Maintain test coverage

## Completion Checklist

### 21. Ready to Contribute
- [ ] All prerequisites installed and configured
- [ ] Local development environment running successfully
- [ ] Can create movie requests and search functionality works
- [ ] Tests pass locally (frontend and backend)
- [ ] Understand git workflow and branch naming
- [ ] Read and understand security guidelines
- [ ] Know how to access documentation and get help

### 22. First Contribution
- [ ] Pick a small issue from Linear or GitHub
- [ ] Create feature branch with descriptive name
- [ ] Implement change following existing patterns
- [ ] Write or update tests if needed
- [ ] Run linting and tests locally
- [ ] Create PR with clear description
- [ ] Respond to code review feedback

### 23. Ongoing Development
- [ ] Stay updated with main branch changes
- [ ] Follow team coding standards and patterns
- [ ] Write meaningful commit messages
- [ ] Keep documentation updated
- [ ] Report and help fix bugs
- [ ] Suggest improvements and optimizations

## Emergency Contacts and Support

### Getting Help
- **Documentation Issues**: Check `/CLAUDE.md` and feature-specific docs
- **Technical Problems**: Review troubleshooting section above
- **Development Questions**: Consult existing code patterns
- **Security Concerns**: Review `/security/` documentation
- **Database Issues**: Check migration documentation in backend

### Quick Reference Commands
```bash
# Start everything
docker-compose -f deployment/docker/docker-compose.local.yml up -d
cd backend && npm run dev &
npm run dev

# Run tests
npm test && cd backend && npm test && cd ..

# Lint and build
npm run lint && npm run build
cd backend && npm run lint && npm run build && cd ..

# Reset database (DESTRUCTIVE)
docker-compose -f deployment/docker/docker-compose.local.yml down -v
docker-compose -f deployment/docker/docker-compose.local.yml up -d
```

---

**Welcome to the Plex Request team! This checklist ensures you have everything needed to contribute effectively. Take your time with each step and don't hesitate to ask questions.**
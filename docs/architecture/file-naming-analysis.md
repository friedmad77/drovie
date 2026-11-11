# File Naming Standardization Analysis

## Overview
Analysis of current file naming conventions and standardization plan for Phase 3 reorganization. This document identifies inconsistencies and defines standards for consistent naming across the codebase.

## Current State Analysis

### Frontend Naming Inconsistencies

#### Icon Components
**Current Inconsistent Naming:**
- `RTIcon.tsx` - Abbreviated name for Rotten Tomatoes
- `TMDBIcon.tsx` - Abbreviated acronym for The Movie Database

**Standardized Naming:**
- `RTIcon.tsx` → `RottenTomatoesIcon.tsx`
- `TMDBIcon.tsx` → `TmdbIcon.tsx`

#### TV Show Components
**Current Mixed Patterns:**
- `TVShowCacheContext.tsx` - Uses `TVShow` prefix
- `TVShowRequestContext.tsx` - Uses `TVShow` prefix
- `TVShowDetailsSkeleton.tsx` - Uses `TVShow` prefix
- `tv-show-details/` directory - Uses kebab-case
- `TVShowDetailsContainer.tsx` - Uses `TVShow` prefix in kebab-case directory
- `useCachedTVShowEnrichment.ts` - Hook uses `TVShow`
- `useTVShowWatchStatus.ts` - Hook uses `TVShow`

**Standardization Decision:**
- **Directory names**: Keep kebab-case (`tv-show-details/`)
- **Component names**: Use consistent `TvShow` prefix (PascalCase)
- **Context/Hook names**: Use consistent `TvShow` prefix

**Planned Renames:**
- `TVShowCacheContext.tsx` → `TvShowCacheContext.tsx`
- `TVShowRequestContext.tsx` → `TvShowRequestContext.tsx`
- `TVShowDetailsSkeleton.tsx` → `TvShowDetailsSkeleton.tsx`
- `TVShowCard.tsx` → `TvShowCard.tsx`
- `TVShowDetailsContainer.tsx` → `TvShowDetailsContainer.tsx`
- `TVShowDetail.tsx` → `TvShowDetail.tsx`
- `TVShowPendingApprovals.tsx` → `TvShowPendingApprovals.tsx`
- `useCachedTVShowEnrichment.ts` → `useCachedTvShowEnrichment.ts`
- `useTVShowWatchStatus.ts` → `useTvShowWatchStatus.ts`
- `TVShowDetailsPage.tsx` → `TvShowDetailsPage.tsx`

### Backend Naming Analysis

#### Service Files
**Current State:** Already consistent with `camelCaseService.ts` pattern
- `plexService.ts` ✅
- `emailService.ts` ✅
- `auditLogService.ts` ✅
- `schedulerService.ts` ✅

**No changes needed for services**

#### Route Files
**Current State:** Inconsistent - some use feature names, others descriptive names
- `auth.ts` - Good: feature-based
- `movies.ts` - Good: feature-based
- `requests.ts` - Good: feature-based
- `tvRequests.ts` - Should be `tv-show-requests.ts` for consistency
- `plexSync.ts` - Could be `plex-sync.ts` for consistency
- `plexAvailability.ts` - Could be `plex-availability.ts` for consistency
- `userPreferences.ts` - Could be `user-preferences.ts` for consistency

**Standardization Plan:**
Routes should use kebab-case when multi-word:
- `tvRequests.ts` → `tv-show-requests.ts`
- `plexSync.ts` → `plex-sync.ts`
- `plexAvailability.ts` → `plex-availability.ts`
- `userPreferences.ts` → `user-preferences.ts`
- `cacheBusting.ts` → `cache-busting.ts`

#### Middleware Files
**Current State:** Minimal but consistent
- `auth.ts` ✅

**Standard:** `camelCase.ts` for single words, `kebab-case.ts` for multi-word

## Frontend Feature-Based Organization Plan

### Current Structure Issues
- **Mixed organization**: Some feature-based (`admin/`, `auth/`, `movie/`), some type-based (`ui/`, `modals/`)
- **Inconsistent grouping**: TV show components split between `tv-show-details/` and general components
- **Unclear boundaries**: Some components could belong to multiple features

### Proposed Feature Structure

```
src/
├── app/                        # Application bootstrap
│   ├── App.tsx
│   ├── main.tsx
│   └── router.tsx             # Route configuration
├── features/                   # Feature-based organization
│   ├── auth/                  # Authentication feature
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── services/
│   │   └── types/
│   ├── movies/                # Movie-related features
│   │   ├── components/
│   │   │   ├── search/        # Movie search components
│   │   │   ├── details/       # Movie details components
│   │   │   └── cards/         # Movie card components
│   │   ├── hooks/
│   │   ├── services/
│   │   └── types/
│   ├── tv-shows/              # TV show features
│   │   ├── components/
│   │   │   ├── details/       # TV show details
│   │   │   ├── seasons/       # Season components
│   │   │   └── cards/         # TV show cards
│   │   ├── hooks/
│   │   ├── services/
│   │   └── types/
│   ├── requests/              # Request management
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── services/
│   │   └── types/
│   ├── admin/                 # Administrative features
│   │   ├── components/
│   │   ├── hooks/
│   │   └── types/
│   └── settings/              # Application settings
│       ├── components/
│       ├── hooks/
│       └── types/
├── shared/                    # Shared across features
│   ├── components/            # Reusable UI components
│   │   ├── ui/               # Basic UI elements
│   │   ├── layout/           # Layout components
│   │   └── modals/           # Modal components
│   ├── hooks/                # Shared custom hooks
│   ├── services/             # Shared services
│   ├── utils/                # Utility functions
│   ├── types/                # Shared type definitions
│   ├── constants/            # Application constants
│   └── contexts/             # Global contexts
└── pages/                    # Page components (route handlers)
```

### Migration Strategy - Frontend

#### Step 1: Create New Structure
```bash
mkdir -p src/app src/features/{auth,movies,tv-shows,requests,admin,settings} src/shared
```

#### Step 2: Move App-Level Files
- `src/App.tsx` → `src/app/App.tsx`
- `src/main.tsx` → `src/app/main.tsx`

#### Step 3: Move Shared Components
- `src/components/ui/` → `src/shared/components/ui/`
- `src/components/layout/` → `src/shared/components/layout/`
- `src/components/modals/` → `src/shared/components/modals/`

#### Step 4: Move by Feature (One at a time)
1. **Auth Feature**
   - `src/components/auth/` → `src/features/auth/components/`

2. **Movies Feature**
   - `src/components/movie/` → `src/features/movies/components/cards/`
   - `src/components/movie-details/` → `src/features/movies/components/details/`
   - `src/components/search/` → `src/features/movies/components/search/`

3. **TV Shows Feature**
   - `src/components/tv-show-details/` → `src/features/tv-shows/components/details/`

4. **Requests Feature**
   - `src/components/requests/` → `src/features/requests/components/`

5. **Admin Feature**
   - `src/components/admin/` → `src/features/admin/components/`

6. **Settings Feature**
   - `src/components/settings/` → `src/features/settings/components/`

#### Step 5: Move Shared Resources
- `src/hooks/` → `src/shared/hooks/` (keep feature-specific hooks with features)
- `src/utils/` → `src/shared/utils/`
- `src/types/` → `src/shared/types/`
- `src/constants/` → `src/shared/constants/`
- `src/contexts/` → `src/shared/contexts/`
- `src/services/` → `src/shared/services/`

## Backend Feature-Based Organization Plan

### Current Structure Issues
- **Route organization**: All routes in single directory without feature grouping
- **Service organization**: All services in single directory, hard to find related services
- **Mixed concerns**: Some files handle multiple features

### Proposed Backend Structure

```
backend/src/
├── app/                       # Application bootstrap
│   ├── index.ts              # Main application entry
│   ├── database.ts           # Database configuration
│   └── middleware.ts         # Global middleware setup
├── features/                 # Feature-based organization
│   ├── auth/                 # Authentication & authorization
│   │   ├── routes/
│   │   ├── services/
│   │   ├── middleware/
│   │   └── types/
│   ├── movies/               # Movie management
│   │   ├── routes/
│   │   ├── services/
│   │   └── types/
│   ├── tv-shows/             # TV show management
│   │   ├── routes/
│   │   ├── services/
│   │   └── types/
│   ├── requests/             # Request management
│   │   ├── routes/
│   │   ├── services/
│   │   └── types/
│   ├── settings/             # Application settings
│   │   ├── routes/
│   │   ├── services/
│   │   └── types/
│   ├── plex/                 # Plex integration
│   │   ├── routes/
│   │   ├── services/
│   │   └── types/
│   ├── notifications/        # Notification system
│   │   ├── routes/
│   │   ├── services/
│   │   └── types/
│   └── torrents/             # Torrent management
│       ├── routes/
│       ├── services/
│       └── types/
├── shared/                   # Shared across features
│   ├── middleware/           # Shared middleware
│   ├── services/             # Shared services
│   ├── utils/                # Utility functions
│   ├── types/                # Shared type definitions
│   └── models/               # Database models
└── db/                       # Database related
    ├── migrations/
    └── legacy-migrations/
```

### Migration Strategy - Backend

#### Step 1: Create New Structure
```bash
mkdir -p backend/src/app backend/src/features/{auth,movies,tv-shows,requests,settings,plex,notifications,torrents} backend/src/shared
```

#### Step 2: Move App-Level Files
- `backend/src/index.ts` → `backend/src/app/index.ts`
- Move database setup to `backend/src/app/database.ts`

#### Step 3: Move by Feature (One at a time)
1. **Auth Feature**
   - `backend/src/routes/auth.ts` → `backend/src/features/auth/routes/auth.ts`
   - `backend/src/middleware/auth.ts` → `backend/src/features/auth/middleware/auth.ts`

2. **Movies Feature**
   - `backend/src/routes/movies.ts` → `backend/src/features/movies/routes/movies.ts`

3. **TV Shows Feature**
   - `backend/src/routes/tvRequests.ts` → `backend/src/features/tv-shows/routes/requests.ts`

4. **Requests Feature**
   - `backend/src/routes/requests.ts` → `backend/src/features/requests/routes/requests.ts`

And so on for each feature...

## Risk Mitigation Plan

### Git Strategy
1. **Feature branches**: Each major reorganization gets its own branch
2. **Atomic commits**: Each file move/rename is a separate commit
3. **Git tags**: Create backup tags before major changes
4. **Rollback plan**: Document exact steps to revert each change

### Testing Strategy
1. **Test after each batch**: Run full test suite after each group of changes
2. **Import validation**: Ensure all imports resolve correctly
3. **Functionality testing**: Test key user flows after major moves
4. **Build validation**: Ensure production build succeeds

### Implementation Order
1. **File naming standardization** (Lower risk)
2. **Shared component moves** (Medium risk)
3. **Feature-by-feature migration** (Higher risk)
4. **Route and service reorganization** (Highest risk)

## Success Criteria
- [ ] All tests pass after migration
- [ ] Production build succeeds
- [ ] All imports resolve correctly
- [ ] No broken functionality
- [ ] Improved code discoverability
- [ ] Clear feature boundaries
- [ ] Reduced cognitive overhead when working on features
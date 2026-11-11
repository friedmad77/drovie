# Frontend Feature-Based Reorganization Plan

## Overview
This document outlines the reorganization of the frontend codebase from component-type-based structure to feature-based structure. This is part of PLX-121 Phase 3: Code Organization (High Risk).

**Current State**: 99 components + 9 pages organized by component type
**Target State**: Feature-based organization with shared components

## Current Structure Analysis

### Current Directory Structure
```
src/
├── components/
│   ├── admin/          # Admin-specific components (5 files)
│   ├── auth/           # Authentication components (2 files)
│   ├── layout/         # Layout components (4 files)
│   ├── modals/         # Modal components (6 files)
│   ├── movie/          # Movie-related components (8 files)
│   ├── movie-details/  # Movie detail components (5 files)
│   ├── requests/       # Request management components (10 files)
│   ├── search/         # Search components (5 files)
│   ├── settings/       # Settings components (8 files)
│   ├── tv-show-details/ # TV show components (7 files)
│   ├── ui/             # UI components (39 files)
│   └── user/           # User components (2 files)
├── pages/              # Page components (9 files)
├── contexts/           # React contexts (5 files)
├── hooks/              # Custom hooks (15 files)
├── services/           # API services (8 files)
├── types/              # TypeScript types (3 files)
└── utils/              # Utility functions (6 files)
```

## Proposed Feature-Based Structure

### Target Directory Structure
```
src/
├── features/
│   ├── authentication/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── pages/
│   │   ├── services/
│   │   └── types/
│   ├── movies/
│   │   ├── components/
│   │   │   ├── search/
│   │   │   ├── details/
│   │   │   └── cards/
│   │   ├── hooks/
│   │   ├── pages/
│   │   ├── services/
│   │   └── types/
│   ├── tv-shows/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── pages/
│   │   ├── services/
│   │   └── types/
│   ├── requests/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── pages/
│   │   ├── services/
│   │   └── types/
│   ├── admin/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── pages/
│   │   ├── services/
│   │   └── types/
│   ├── settings/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── pages/
│   │   ├── services/
│   │   └── types/
│   └── user/
│       ├── components/
│       ├── hooks/
│       ├── pages/
│       ├── services/
│       └── types/
├── shared/
│   ├── components/
│   │   ├── ui/         # Basic UI components
│   │   ├── layout/     # Layout components
│   │   └── modals/     # Reusable modal components
│   ├── hooks/          # Shared custom hooks
│   ├── services/       # Shared API services
│   ├── types/          # Global TypeScript types
│   ├── utils/          # Utility functions
│   └── constants/      # Global constants
├── app/
│   ├── pages/          # Route-level page components
│   ├── layouts/        # App-level layouts
│   └── providers/      # Context providers
└── test/
    ├── helpers/        # Test utilities
    ├── mocks/          # Mock data and services
    └── setup/          # Test setup files
```

## Feature Domain Analysis

### 1. Authentication Feature
**Current Components**:
- `src/components/auth/` (2 files)
- Authentication-related pages, hooks, contexts

**Proposed Structure**:
```
src/features/authentication/
├── components/
│   ├── LoginForm.tsx
│   └── AuthGuard.tsx
├── hooks/
│   ├── useAuth.ts
│   └── useAuthRedirect.ts
├── pages/
│   └── LoginPage.tsx
├── services/
│   └── authService.ts
└── types/
    └── auth.types.ts
```

### 2. Movies Feature
**Current Components**:
- `src/components/movie/` (8 files)
- `src/components/movie-details/` (5 files)
- `src/components/search/` (5 files - movie search)
- Movie-related pages, hooks, services

**Proposed Structure**:
```
src/features/movies/
├── components/
│   ├── search/
│   │   ├── MovieSearchContainer.tsx
│   │   ├── MovieSearchBar.tsx
│   │   └── SearchFilters.tsx
│   ├── details/
│   │   ├── MovieInfo.tsx
│   │   ├── MovieMetadata.tsx
│   │   └── MovieTrailer.tsx
│   ├── cards/
│   │   ├── MovieCard.tsx
│   │   ├── MoviePoster.tsx
│   │   └── MovieGridCard.tsx
│   └── forms/
│       └── RequestForm.tsx
├── hooks/
│   ├── useMovieSearch.ts
│   ├── useMovieDetails.ts
│   └── useMovieRequests.ts
├── pages/
│   ├── MovieSearchPage.tsx
│   └── MovieDetailsPage.tsx
├── services/
│   ├── movieService.ts
│   └── tmdbService.ts
└── types/
    └── movie.types.ts
```

### 3. TV Shows Feature
**Current Components**:
- `src/components/tv-show-details/` (7 files)
- TV show related hooks and services

**Proposed Structure**:
```
src/features/tv-shows/
├── components/
│   ├── TVShowCard.tsx
│   ├── EpisodeList.tsx
│   ├── SeasonSelector.tsx
│   └── EpisodeRequestForm.tsx
├── hooks/
│   ├── useTVShowDetails.ts
│   └── useEpisodeRequests.ts
├── pages/
│   └── TVShowDetailsPage.tsx
├── services/
│   └── tvShowService.ts
└── types/
    └── tvShow.types.ts
```

### 4. Requests Feature
**Current Components**:
- `src/components/requests/` (10 files)
- Request management hooks and services

**Proposed Structure**:
```
src/features/requests/
├── components/
│   ├── RequestList.tsx
│   ├── RequestCard.tsx
│   ├── RequestFilters.tsx
│   ├── RequestStatusBadge.tsx
│   └── BulkRequestActions.tsx
├── hooks/
│   ├── useRequests.ts
│   ├── useRequestActions.ts
│   └── useRequestFilters.ts
├── pages/
│   └── RequestsPage.tsx
├── services/
│   └── requestService.ts
└── types/
    └── request.types.ts
```

### 5. Admin Feature
**Current Components**:
- `src/components/admin/` (5 files)
- Admin-specific hooks and services

**Proposed Structure**:
```
src/features/admin/
├── components/
│   ├── PendingApprovals.tsx
│   ├── UserRequests.tsx
│   ├── SystemStats.tsx
│   └── TorrentSearch.tsx
├── hooks/
│   ├── useAdminData.ts
│   └── useUserManagement.ts
├── pages/
│   ├── AdminDashboard.tsx
│   └── UserManagementPage.tsx
├── services/
│   └── adminService.ts
└── types/
    └── admin.types.ts
```

### 6. Settings Feature
**Current Components**:
- `src/components/settings/` (8 files)
- Settings-related hooks and services

**Proposed Structure**:
```
src/features/settings/
├── components/
│   ├── SettingsForm.tsx
│   ├── NotificationSettings.tsx
│   ├── APIKeySettings.tsx
│   └── SystemSettings.tsx
├── hooks/
│   ├── useSettings.ts
│   └── useNotificationSettings.ts
├── pages/
│   └── SettingsPage.tsx
├── services/
│   └── settingsService.ts
└── types/
    └── settings.types.ts
```

### 7. User Feature
**Current Components**:
- `src/components/user/` (2 files)
- User-specific hooks and services

**Proposed Structure**:
```
src/features/user/
├── components/
│   ├── UserProfile.tsx
│   └── UserPreferences.tsx
├── hooks/
│   └── useUserPreferences.ts
├── pages/
│   └── UserProfilePage.tsx
├── services/
│   └── userService.ts
└── types/
    └── user.types.ts
```

## Shared Components Analysis

### UI Components (39 files)
These will move to `src/shared/components/ui/`:
- Basic UI: Button, Input, Card, Modal, etc.
- Icons and visual elements
- Form components
- Status indicators
- Loading states

### Layout Components (4 files)
These will move to `src/shared/components/layout/`:
- Header, Footer, Sidebar
- Page layouts and containers

### Modal Components (6 files)
These will move to `src/shared/components/modals/`:
- Reusable modal components
- Confirmation dialogs
- Form modals

## Migration Strategy

### Phase 1: Preparation and Planning
1. **Create new directory structure** without moving files
2. **Analyze component dependencies** to identify shared vs feature-specific
3. **Create import mapping** for all components
4. **Validate build system** with new structure

### Phase 2: Move Shared Components
1. **Move UI components** to `src/shared/components/ui/`
2. **Move layout components** to `src/shared/components/layout/`
3. **Move modal components** to `src/shared/components/modals/`
4. **Update imports** for shared components
5. **Test build process**

### Phase 3: Create Feature Directories
1. **Create feature directory structure**
2. **Move feature-specific components** to respective features
3. **Move related hooks, services, types** to features
4. **Update all import paths**
5. **Test each feature independently**

### Phase 4: Move Pages and App Structure
1. **Move pages** to appropriate features or app directory
2. **Reorganize contexts** into features or shared
3. **Update routing configuration**
4. **Test complete application**

### Phase 5: Cleanup and Validation
1. **Remove empty directories**
2. **Update documentation**
3. **Validate all imports and builds**
4. **Run complete test suite**

## Risk Mitigation

### High-Risk Areas
1. **Import path complexity**: Many interdependent imports
2. **Circular dependencies**: Potential issues with feature boundaries
3. **Build configuration**: May need updates for new structure
4. **Test file paths**: Need to update test imports

### Mitigation Strategies
1. **Incremental approach**: Move in small, testable batches
2. **Automated import updates**: Use scripts for bulk import changes
3. **Dependency mapping**: Create clear feature boundaries
4. **Rollback plan**: Keep git commits small for easy rollback
5. **Build validation**: Test after each phase

## Testing Strategy

### After Each Phase
1. **Build validation**: `npm run build` must pass
2. **Type checking**: `npm run type-check` must pass
3. **Linting**: `npm run lint` must pass
4. **Unit tests**: `npm test` must pass
5. **Development server**: `npm run dev` must start successfully

### Integration Testing
1. **Feature isolation**: Each feature should build independently
2. **Cross-feature imports**: Validate shared component usage
3. **Page routing**: Ensure all routes work with new structure
4. **API integration**: Verify service layer organization

## File Movement Tracking

### Batch 1: Shared UI Components (Low Risk)
- Move `src/components/ui/` → `src/shared/components/ui/`
- Update ~40 import references

### Batch 2: Layout Components (Low Risk)
- Move `src/components/layout/` → `src/shared/components/layout/`
- Update ~10 import references

### Batch 3: Modal Components (Medium Risk)
- Move `src/components/modals/` → `src/shared/components/modals/`
- Update ~15 import references

### Batch 4: Authentication Feature (Medium Risk)
- Move auth components, hooks, services to feature
- Update ~20 import references

### Batch 5: Movies Feature (High Risk)
- Move movie, movie-details, search components
- Update ~60 import references
- Largest feature with most dependencies

### Batch 6: Remaining Features (Medium Risk)
- Move TV shows, requests, admin, settings, user
- Update remaining import references

## Success Criteria

### Technical Success
- [ ] All builds pass (dev, prod, test)
- [ ] No TypeScript errors
- [ ] No ESLint errors
- [ ] All tests pass
- [ ] Development server starts without errors
- [ ] All features function correctly

### Architectural Success
- [ ] Clear feature boundaries established
- [ ] Reduced coupling between features
- [ ] Shared components properly isolated
- [ ] Import paths are logical and maintainable
- [ ] Feature domains are self-contained

## Rollback Plan

### If Issues Arise
1. **Immediate rollback**: `git reset --hard [last-good-commit]`
2. **Partial rollback**: Revert specific file moves if isolated issues
3. **Import fixes**: Use automated scripts to fix import paths
4. **Build debugging**: Check build configuration and paths

### Prevention
1. **Small commits**: Each batch is a separate commit
2. **Incremental testing**: Test after each file move batch
3. **Backup branches**: Create backup branches before major moves
4. **Documentation**: Keep detailed log of changes made

## Timeline Estimate

### Phase 1: Preparation (1-2 hours)
- Directory creation and dependency analysis

### Phase 2: Shared Components (2-3 hours)
- Move UI, layout, modal components with import updates

### Phase 3: Feature Creation (4-6 hours)
- Create feature directories and move components

### Phase 4: Pages and App (2-3 hours)
- Reorganize app-level structure

### Phase 5: Cleanup (1-2 hours)
- Final validation and documentation updates

**Total Estimated Time: 10-16 hours**

## Next Steps

1. **Get approval** for reorganization plan
2. **Create feature directory structure**
3. **Begin with Batch 1: Shared UI Components**
4. **Proceed incrementally** through each batch
5. **Test thoroughly** after each phase

This reorganization will significantly improve code maintainability, feature isolation, and developer experience while reducing coupling between different parts of the application.
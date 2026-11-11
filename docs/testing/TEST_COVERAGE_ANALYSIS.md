# Test Coverage Analysis & Recommendations

## Executive Summary

This document provides a comprehensive analysis of test coverage opportunities across the Plex Request application. The analysis identifies gaps in testing and provides prioritized recommendations for improving test coverage.

**Current State:**
- **Frontend**: ~5 test files (mostly utilities, minimal component/hook coverage)
- **Backend**: ~15 test files (services have some coverage, routes mostly untested)
- **Integration**: ~6 integration tests (external services, basic API)

**Coverage Gaps Identified:**
- Frontend hooks: 0% coverage (16 custom hooks untested)
- Frontend contexts: 0% coverage (8 context providers untested)
- Frontend components: <5% coverage (minimal component tests)
- Backend routes: ~10% coverage (most routes untested)
- Backend services: ~40% coverage (many critical services untested)
- Complex business logic: Limited coverage

---

## Priority 1: Critical Business Logic (High Priority)

### 1.1 Frontend Custom Hooks (16 hooks - 0% coverage)

**Impact**: High - Hooks contain core business logic used throughout the app

#### High Priority Hooks:
1. **`useFormReducer`** (`src/shared/hooks/useFormReducer.ts`)
   - Complex reducer logic with validation
   - Used in forms across the app
   - **Test**: All reducer actions, validation logic, form state management
   - **Priority**: 🔴 Critical

2. **`useAsyncOperation`** (`src/shared/hooks/useAsyncOperation.ts`)
   - Manages async operations with loading/error states
   - Used in 4+ components
   - **Test**: Loading states, error handling, execute function, clearError
   - **Priority**: 🔴 Critical

3. **`useEventBus`** (`src/shared/hooks/useEventBus.ts`)
   - Event subscription management
   - **Test**: Subscription/unsubscription, cleanup, conditional subscription
   - **Priority**: 🟡 High

4. **`useServerEvents`** (`src/shared/contexts/ServerEventsContext.tsx`)
   - Server-Sent Events integration
   - **Test**: Connection handling, event parsing, reconnection logic
   - **Priority**: 🔴 Critical

5. **`useVersionCheck`** (`src/shared/hooks/useVersionCheck.ts`)
   - Version detection and update prompts
   - **Test**: Version comparison, update detection, reload logic
   - **Priority**: 🟡 High

6. **`useMovieSearch`** (`src/features/movies/hooks/useMovieSearch.ts`)
   - Movie search state management
   - **Test**: Search state, pagination, filters, debouncing
   - **Priority**: 🔴 Critical

7. **`useMovieDetails`** (`src/features/movies/hooks/useMovieDetails.ts`)
   - Movie detail fetching and caching
   - **Test**: Data fetching, caching, error handling
   - **Priority**: 🟡 High

8. **`useBulkOperation`** (`src/features/admin/hooks/useBulkOperation.ts`)
   - Complex bulk operation state management
   - **Test**: Operation state, progress tracking, error handling
   - **Priority**: 🔴 Critical

#### Medium Priority Hooks:
- `usePlexAvailabilityCheck` - Plex availability checking
- `useTorrentAvailabilityCheck` - Torrent availability checking
- `useUserRequests` - User request management
- `useSettingsToggle` - Settings toggle logic
- `useScoringWeights` - Scoring weights management
- `useEagerCachedEnrichment` - Caching logic
- `useViewportDetection` - Viewport detection
- `useHeaderHeight` - Header height calculation

**Recommended Test Structure:**
```typescript
// Example: useFormReducer.test.ts
describe('useFormReducer', () => {
  it('should initialize with default values', () => {});
  it('should update field values', () => {});
  it('should validate fields on change', () => {});
  it('should track dirty state', () => {});
  it('should handle form reset', () => {});
  it('should clear errors when values change', () => {});
});
```

---

### 1.2 Frontend Context Providers (8 contexts - 0% coverage)

**Impact**: High - Contexts manage global application state

#### Critical Contexts:
1. **`AuthContext`** (`src/features/authentication/AuthContext.tsx`)
   - Authentication state, token management, auto-login
   - **Test**: Login/logout, token expiration, auto-login, OAuth flow
   - **Priority**: 🔴 Critical

2. **`RequestContext`** (`src/shared/contexts/RequestContext.tsx`)
   - Request state management (add, update, delete)
   - **Test**: CRUD operations, state updates, error handling
   - **Priority**: 🔴 Critical

3. **`UIContext`** (`src/shared/contexts/UIContext.tsx`)
   - Modal and toast state management
   - **Test**: Modal open/close, toast display, loading states
   - **Priority**: 🟡 High

4. **`SettingsContext`** (`src/shared/contexts/SettingsContext.tsx`)
   - Settings fetching and caching
   - **Test**: Settings fetch, caching, authentication dependency
   - **Priority**: 🟡 High

5. **`ServerEventsContext`** (`src/shared/contexts/ServerEventsContext.tsx`)
   - Server-Sent Events connection management
   - **Test**: Connection lifecycle, event handling, reconnection
   - **Priority**: 🔴 Critical

6. **`MovieCacheContext`** (`src/shared/contexts/MovieCacheContext.tsx`)
   - Movie data caching and management
   - **Test**: Cache operations, invalidation, fetching
   - **Priority**: 🟡 High

7. **`UnifiedTVShowContext`** (`src/features/tv-shows/contexts/UnifiedTVShowContext.tsx`)
   - Complex TV show state management
   - **Test**: Request management, enrichment, episode tracking
   - **Priority**: 🟡 High

8. **`SearchContext`** (`src/shared/contexts/SearchContext.tsx`)
   - Search state management
   - **Test**: Search state, filters, pagination
   - **Priority**: 🟢 Medium

**Recommended Test Structure:**
```typescript
// Example: AuthContext.test.tsx
describe('AuthContext', () => {
  it('should provide authentication state', () => {});
  it('should handle login', () => {});
  it('should handle logout', () => {});
  it('should handle token expiration', () => {});
  it('should handle auto-login', () => {});
});
```

---

### 1.3 Backend Services (Many untested)

**Impact**: High - Services contain core business logic

#### Critical Services (No Tests):
1. **`SchedulerService`** (`backend/src/features/admin/services/schedulerService.ts`)
   - Background job scheduling (test file exists but disabled)
   - **Test**: Start/stop, interval management, status checks, error handling
   - **Priority**: 🔴 Critical

2. **`PlexSyncService`** (`backend/src/features/plex/services/plexSyncService.ts`)
   - Plex server synchronization (1,458 lines)
   - **Test**: Sync operations, conflict resolution, error handling
   - **Priority**: 🔴 Critical

3. **`PlexAvailabilityService`** (`backend/src/features/plex/services/plexAvailabilityService.ts`)
   - Plex availability checking (test file disabled)
   - **Test**: Availability checks, status updates, error handling
   - **Priority**: 🔴 Critical

4. **`AvailabilityService`** (`backend/src/features/requests/services/availabilityService.ts`)
   - Torrent availability checking (1,029 lines)
   - **Test**: Availability checks, status transitions, error handling
   - **Priority**: 🔴 Critical

5. **`AvailabilityCheckService`** (`backend/src/features/requests/services/availabilityCheckService.ts`)
   - Request availability checking (985 lines)
   - **Test**: Check logic, status updates, error handling
   - **Priority**: 🔴 Critical

6. **`BulkSearchService`** (`backend/src/features/torrents/services/bulkSearchService.ts`)
   - Bulk torrent search orchestration (588 lines)
   - **Test**: Search orchestration, queue management, error recovery
   - **Priority**: 🔴 Critical

7. **`TorrentSearchService`** (`backend/src/features/torrents/services/torrentSearchService.ts`)
   - Torrent search logic (329 lines)
   - **Test**: Search operations, scoring, error handling
   - **Priority**: 🟡 High

8. **`TVShowGroupingService`** (`backend/src/features/torrents/services/tvShowGroupingService.ts`)
   - TV show grouping logic (260 lines)
   - **Test**: Grouping logic, season pack detection, error handling
   - **Priority**: 🟡 High

9. **`BulkOperationRepository`** (`backend/src/features/torrents/services/bulkOperationRepository.ts`)
   - Database operations for bulk operations (455 lines)
   - **Test**: CRUD operations, filtering, scoring storage
   - **Priority**: 🟡 High

10. **`AuthService`** (`backend/src/features/authentication/services/authService.ts`)
    - Authentication logic (342 lines)
    - **Test**: Login, token generation, password validation, OAuth
    - **Priority**: 🔴 Critical

11. **`RefreshTokenService`** (`backend/src/features/authentication/services/refreshTokenService.ts`)
    - Token refresh logic (305 lines)
    - **Test**: Token refresh, expiration handling, cleanup
    - **Priority**: 🟡 High

12. **`PutioService`** (`backend/src/features/external-services/services/putioService.ts`)
    - Put.io integration
    - **Test**: Transfer operations, error handling, retry logic
    - **Priority**: 🟡 High

13. **`PushNotificationService`** (`backend/src/features/external-services/services/pushNotificationService.ts`)
    - Push notification management
    - **Test**: Subscription management, sending, error handling
    - **Priority**: 🟡 High

14. **`NASStorageService`** (`backend/src/features/admin/services/nasStorageService.ts`)
    - NAS storage monitoring
    - **Test**: Storage checks, threshold detection, error handling
    - **Priority**: 🟢 Medium

15. **`ApiResponseCacheService`** (`backend/src/features/admin/services/apiResponseCacheService.ts`)
    - API response caching
    - **Test**: Cache operations, invalidation, TTL handling
    - **Priority**: 🟢 Medium

**Services with Tests (Good):**
- ✅ `auditLogService` - Has tests
- ✅ `emailService` - Has tests
- ✅ `settingsService` - Has tests
- ✅ `torrentScoringService` - Has tests

---

### 1.4 Backend Routes (Mostly Untested)

**Impact**: High - Routes are the API contract

#### Critical Routes (No Tests):
1. **Authentication Routes** (`backend/src/features/authentication/routes/`)
   - `auth.ts` - Main auth endpoints
   - `passwordAuth.ts` - Password authentication
   - `oauthAuth.ts` - OAuth authentication
   - `tokenAuth.ts` - Token authentication
   - `user-preferences.ts` - User preferences
   - **Test**: All endpoints, validation, error handling, security
   - **Priority**: 🔴 Critical

2. **Request Routes** (`backend/src/features/requests/routes/requests.ts`)
   - Movie request CRUD operations
   - **Test**: Create, read, update, delete, status changes
   - **Priority**: 🔴 Critical

3. **TV Request Routes** (`backend/src/features/tv-shows/routes/tv-show-requests.ts`)
   - TV show request operations
   - **Test**: Episode requests, season requests, status management
   - **Priority**: 🔴 Critical

4. **Bulk Search Routes** (`backend/src/features/torrents/routes/bulkSearch.ts`)
   - Bulk torrent search endpoints
   - **Test**: Search initiation, progress tracking, results
   - **Priority**: 🔴 Critical

5. **Settings Routes** (`backend/src/features/admin/routes/settings.ts`)
   - Settings management
   - **Test**: Get/update settings, validation, admin checks
   - **Priority**: 🟡 High

6. **Plex Routes** (`backend/src/features/plex/routes/`)
   - Plex integration endpoints
   - **Test**: Connection, sync, availability checks
   - **Priority**: 🟡 High

7. **Webhook Routes** (`backend/src/features/webhooks/routes/webhook.ts`)
   - Webhook endpoints
   - **Test**: Webhook processing, authentication, rate limiting
   - **Priority**: 🟡 High

8. **SSE Routes** (`backend/src/features/admin/routes/sse.ts`)
   - Server-Sent Events endpoints
   - **Test**: Connection handling, event broadcasting
   - **Priority**: 🟡 High

**Recommended Test Structure:**
```typescript
// Example: requests.test.ts
describe('POST /api/movie-requests', () => {
  it('should create a new request', () => {});
  it('should validate required fields', () => {});
  it('should require authentication', () => {});
  it('should handle errors gracefully', () => {});
});
```

---

## Priority 2: Component Testing (Medium Priority)

### 2.1 Critical Components

**Impact**: Medium - Components are the user interface

#### High Priority Components:
1. **`RequestPage`** (`src/features/requests/pages/RequestPage.tsx`)
   - Main request page (571 lines)
   - **Test**: Rendering, search functionality, request display
   - **Priority**: 🟡 High

2. **`MovieDetailsPage`** (`src/features/movies/pages/MovieDetailsPage.tsx`)
   - Movie detail display
   - **Test**: Data display, request submission, interactions
   - **Priority**: 🟡 High

3. **`SettingsPage`** (`src/features/settings/pages/SettingsPage.tsx`)
   - Settings management UI
   - **Test**: Settings display, updates, validation
   - **Priority**: 🟡 High

4. **`BulkTorrentSearch`** (`src/features/admin/components/BulkTorrentSearch.tsx`)
   - Bulk search interface (237 lines)
   - **Test**: Search initiation, progress display, results
   - **Priority**: 🟡 High

5. **`SimpleUserAdminPage`** (`src/features/admin/pages/SimpleUserAdminPage.tsx`)
   - User admin interface
   - **Test**: User list, filtering, actions
   - **Priority**: 🟢 Medium

6. **`Login`** (`src/features/authentication/components/Login.tsx`)
   - Login component
   - **Test**: Form submission, error handling, OAuth
   - **Priority**: 🟡 High

#### Medium Priority Components:
- Form components (RequestForm, etc.)
- Modal components
- Card components (MovieCard, TVShowCard)
- Search components
- Admin components

**Recommended Test Structure:**
```typescript
// Example: RequestPage.test.tsx
describe('RequestPage', () => {
  it('should render search interface', () => {});
  it('should display requests', () => {});
  it('should handle search', () => {});
  it('should handle request actions', () => {});
});
```

---

## Priority 3: Utility Functions (Medium Priority)

### 3.1 Frontend Utilities

**Impact**: Medium - Utilities support core functionality

1. **`apiClient`** (`src/shared/utils/apiClient.ts`)
   - API client with caching
   - **Test**: Request handling, caching, error handling, token management
   - **Priority**: 🟡 High

2. **Date utilities** (if any)
   - **Test**: Date formatting, calculations
   - **Priority**: 🟢 Medium

3. **Transform utilities** (`src/shared/utils/tvShowTransformers.ts` - has tests ✅)
   - **Test**: Data transformations
   - **Priority**: ✅ Covered

### 3.2 Backend Utilities

1. **`torrentMatching`** (`backend/src/shared/utils/torrentMatching.ts` - has tests ✅)
   - **Test**: Torrent matching logic
   - **Priority**: ✅ Covered

2. **Date utilities** (if any)
   - **Test**: Date calculations, formatting
   - **Priority**: 🟢 Medium

3. **Validation utilities** (`backend/src/features/authentication/routes/validation.ts`)
   - **Test**: Input validation, sanitization
   - **Priority**: 🟡 High

---

## Priority 4: Integration Tests (Lower Priority)

### 4.1 API Integration Tests

**Current**: Some basic integration tests exist

**Missing**:
1. **End-to-end request flow**
   - User searches → requests → admin approves → status updates
   - **Priority**: 🟡 High

2. **Authentication flow**
   - Login → token refresh → logout
   - **Priority**: 🟡 High

3. **Bulk operation flow**
   - Initiate → progress → completion
   - **Priority**: 🟡 High

4. **Plex sync flow**
   - Sync initiation → progress → completion
   - **Priority**: 🟢 Medium

### 4.2 Database Integration Tests

**Current**: Migration system tests exist

**Missing**:
1. **Transaction tests**
   - Rollback scenarios, concurrent operations
   - **Priority**: 🟡 High

2. **Query performance tests**
   - Complex queries, indexing validation
   - **Priority**: 🟢 Medium

---

## Priority 5: Edge Cases (Lower Priority)

### 5.1 Error Handling
- Network failures
- Timeout handling
- Invalid data handling
- Concurrent request handling

### 5.2 Edge Cases
- Empty states
- Large datasets
- Special characters in inputs
- Boundary conditions

---

## Test Implementation Recommendations

### 1. Test Organization
- Follow existing structure in `testing/` directory
- Unit tests: `testing/unit/`
- Integration tests: `testing/integration/`
- Keep tests co-located with source when appropriate

### 2. Testing Tools
- **Frontend**: Vitest + React Testing Library (already configured)
- **Backend**: Jest + Supertest (already configured)
- **Mocking**: MSW for API mocking (already available)

### 3. Test Coverage Goals
- **Critical hooks**: 90%+ coverage
- **Critical contexts**: 85%+ coverage
- **Critical services**: 90%+ coverage
- **Critical routes**: 85%+ coverage
- **Components**: 70%+ coverage (focus on logic, not rendering)

### 4. Test Writing Strategy

#### Phase 1: Critical Business Logic (Weeks 1-2)
1. Frontend hooks (useFormReducer, useAsyncOperation, useServerEvents)
2. Frontend contexts (AuthContext, RequestContext, ServerEventsContext)
3. Backend services (SchedulerService, AuthService, AvailabilityService)

#### Phase 2: API & Routes (Weeks 3-4)
1. Authentication routes
2. Request routes
3. Bulk search routes
4. Settings routes

#### Phase 3: Components & UI (Weeks 5-6)
1. Critical pages (RequestPage, MovieDetailsPage, SettingsPage)
2. Form components
3. Admin components

#### Phase 4: Integration & E2E (Weeks 7-8)
1. End-to-end user flows
2. API integration tests
3. Database integration tests

### 5. Test Quality Guidelines

1. **Arrange-Act-Assert** pattern
2. **Descriptive test names** - "should [action] when [condition]"
3. **Single responsibility** - One assertion per test when possible
4. **Independent tests** - No test dependencies
5. **Fast execution** - Unit tests should be fast (<100ms each)
6. **Mock external dependencies** - External APIs, databases, time
7. **Test error cases** - Not just happy paths
8. **Test edge cases** - Boundary conditions, empty states

### 6. Example Test Template

```typescript
// Frontend Hook Test
import { renderHook, act } from '@testing-library/react';
import { useFormReducer } from './useFormReducer';

describe('useFormReducer', () => {
  it('should initialize with default values', () => {
    const { result } = renderHook(() => 
      useFormReducer({ name: '', email: '' })
    );
    
    expect(result.current.values).toEqual({ name: '', email: '' });
    expect(result.current.isValid).toBe(true);
    expect(result.current.isDirty).toBe(false);
  });

  it('should update field values', () => {
    const { result } = renderHook(() => 
      useFormReducer({ name: '', email: '' })
    );
    
    act(() => {
      result.current.setFieldValue('name', 'John');
    });
    
    expect(result.current.values.name).toBe('John');
    expect(result.current.isDirty).toBe(true);
  });
});
```

```typescript
// Backend Service Test
import { SchedulerService } from './schedulerService';
import settingsService from '../settingsService';

jest.mock('../settingsService');

describe('SchedulerService', () => {
  let scheduler: SchedulerService;

  beforeEach(() => {
    scheduler = SchedulerService.getInstance();
    jest.clearAllMocks();
  });

  it('should start scheduler when enabled', async () => {
    (settingsService.getSetting as jest.Mock).mockResolvedValue(true);
    
    await scheduler.start();
    
    expect(scheduler.isRunning()).toBe(true);
  });

  it('should not start scheduler when disabled', async () => {
    (settingsService.getSetting as jest.Mock).mockResolvedValue(false);
    
    await scheduler.start();
    
    expect(scheduler.isRunning()).toBe(false);
  });
});
```

```typescript
// Backend Route Test
import request from 'supertest';
import app from '../../index';

describe('POST /api/movie-requests', () => {
  it('should create a new request', async () => {
    const response = await request(app)
      .post('/api/movie-requests')
      .set('Authorization', 'Bearer valid-token')
      .send({
        movieId: 123,
        movieTitle: 'Test Movie',
        requesterName: 'Test User'
      });
    
    expect(response.status).toBe(201);
    expect(response.body).toHaveProperty('id');
  });

  it('should require authentication', async () => {
    const response = await request(app)
      .post('/api/movie-requests')
      .send({ movieId: 123 });
    
    expect(response.status).toBe(401);
  });
});
```

---

## Metrics & Tracking

### Coverage Goals by Category

| Category | Current | Target | Priority |
|----------|---------|--------|----------|
| Frontend Hooks | 0% | 90% | 🔴 Critical |
| Frontend Contexts | 0% | 85% | 🔴 Critical |
| Frontend Components | <5% | 70% | 🟡 High |
| Backend Services | ~40% | 90% | 🔴 Critical |
| Backend Routes | ~10% | 85% | 🔴 Critical |
| Integration Tests | ~30% | 70% | 🟡 High |

### Success Criteria

1. **Critical paths covered**: All authentication, request management, and core business logic
2. **Error handling tested**: All error paths have test coverage
3. **Edge cases covered**: Boundary conditions and empty states tested
4. **Fast test suite**: Unit tests complete in <30 seconds
5. **CI/CD integration**: All tests run automatically on PR

---

## Next Steps

1. **Review this document** with the team
2. **Prioritize** based on business needs
3. **Create Linear issues** for test implementation
4. **Start with Phase 1** (Critical Business Logic)
5. **Track progress** using coverage reports
6. **Iterate** based on findings

---

## Notes

- Tests marked as `.disabled` should be reviewed and either fixed or removed
- Some services are very large (1000+ lines) - consider breaking into smaller units for better testability
- Focus on testing behavior, not implementation details
- Use integration tests sparingly - prefer unit tests for speed
- Mock external dependencies (APIs, databases) in unit tests
- Use real dependencies in integration tests

---

*Last Updated: 2025-01-27*
*Analysis based on codebase review*


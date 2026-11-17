# Frontend Architecture & Context

## Overview
React 18 + TypeScript frontend for Plex request management system. Built with modern development practices and focused on maintainability and developer experience.

## Architecture Decisions
- **Feature-based organization**: Each feature is self-contained with components, hooks, and types
- **Shared components**: Reusable UI components in `/shared` for cross-feature usage
- **Context providers**: Feature-specific contexts for state management
- **Custom hooks**: Business logic abstraction and reusable state management
- **TypeScript-first**: Strong typing throughout for better developer experience

## Key Technologies
- **React 18** with hooks and concurrent features
- **TypeScript** for type safety and better IDE support
- **Tailwind CSS** for utility-first styling
- **Vite** for fast build tooling and hot module replacement
- **Vitest** for unit and integration testing
- **React Router** for client-side routing

## Component Patterns
- **Compound components**: For complex UI like modals and forms
- **Render props**: For flexible component composition
- **Custom hooks**: For state and side effect management
- **Higher-order components**: For cross-cutting concerns like authentication

### Production Build Considerations

**CRITICAL: Always use `displayName` when checking component types**

In production builds, JavaScript minification transforms function names (e.g., `MovieInfo` → `e`). This breaks any code that relies on `component.name` to identify components.

**Problem Pattern** (breaks in production):
```typescript
// ❌ WRONG - name gets minified in production
const isMovieInfo = component.name === 'MovieInfo';
```

**Solution Pattern** (works in all environments):
```typescript
// ✅ CORRECT - displayName survives minification
const isMovieInfo = component.displayName === 'MovieInfo';

// And add displayName to your component:
export const MovieInfo: React.FC<Props> = (props) => { ... };
MovieInfo.displayName = 'MovieInfo';
```

**When to add `displayName`**:
- Any component that needs to be identified by type in parent components
- Components rendered via `React.Children.map` with type checking
- Components used in conditional rendering based on type

**Example**: `MovieDetailsContainer` uses `displayName` to find `MovieInfo` in its children tree and render it in the correct flex container position.

## State Management Strategy
- **Context API** for global application state
- **Local state** with useState/useReducer for component-specific state
- **Custom hooks** for shared state logic and side effects
- **No external state library**: React's built-in state management sufficient for current needs

### SettingsContext - UI Feature Toggles

**Location**: `src/shared/contexts/SettingsContext.tsx`

**Purpose**: Provides global access to UI feature toggle settings (which homepage sections are enabled/disabled)

**Important Behavior**:
- **Authentication required**: Only fetches settings when `isAuthenticated === true`
- **Graceful defaults**: Returns sensible defaults when not authenticated (login page)
- **Auto-refresh on login**: `isAuthenticated` dependency triggers fetch when user logs in
- **No 401 errors**: Prevents unnecessary API calls on login page

**Backend Integration**:
- Fetches from `/api/settings/public` (authenticated users only)
- Backend filters response to only include non-sensitive UI toggles
- See `backend/src/CLAUDE.md` → "Settings API Endpoints" for backend details

**Usage Pattern**:
```typescript
const { isStreamingMoviesEnabled, isTrendingMoviesEnabled } = useSettings();

// Conditionally render homepage sections
{isTrendingMoviesEnabled && <FeaturedMovies />}
```

**Provider Nesting**:
- Nested inside `AuthProvider` in `App.tsx` (line 250)
- Has access to authentication state via `useAuth()` hook
- Wraps all authenticated routes and components

## Routing Structure
- **Base path**: an absolute `VITE_BASE_PATH` at build time (dev, production nginx build: `/drovie/`), or, in the single app image, a relative build whose base comes from the `<base href>` the backend writes into index.html from `BASE_PATH` (PLX-364). `BASE_PATH` in `shared/utils/basePath.ts` handles both. Use `appUrl()` from `shared/utils/basePath.ts` for any non-router URL; never hardcode `/plex`
- **Feature-based routes**: Nested routes organized by feature domains
- **Protected routes**: AuthGuard component for authentication checks
- **Dynamic routing**: Movie and TV show details with dynamic parameters

## Directory Structure
```
src/
├── CLAUDE.md (this file)
├── App.tsx              # Root component + route definitions
├── main.tsx             # Entry point
├── index.css            # Global styles + utility classes
├── features/            # Feature modules (self-contained: components/hooks/pages/types)
│   ├── admin/
│   ├── authentication/
│   ├── discover/
│   ├── lists/
│   ├── movies/
│   ├── person/
│   ├── personalization/
│   ├── requests/
│   ├── search/
│   ├── settings/
│   ├── streaming/
│   ├── tv-shows/
│   ├── user/
│   └── watchlist/
├── shared/              # Cross-feature reusables
│   ├── components/      # UI primitives (Button, Card, Modal, etc.)
│   ├── contexts/        # Global contexts (Auth, Settings, etc.)
│   ├── hooks/
│   ├── graphql/         # Generated GraphQL types + queries
│   ├── services/
│   ├── types/
│   └── utils/
├── components/          # Legacy components not yet migrated to features/
├── constants/
├── utils/               # Legacy utilities (prefer src/shared/utils for new code)
└── test/                # Vitest setup
```

**Note**: A small number of files remain in legacy `components/` and `utils/` at the src root. New code should go in `features/` or `shared/`.

## Key Features
- **Movie Management**: Search, request, and track movie availability
- **TV Show Support**: Episode-level requesting and management
- **Admin Interface**: Request management and system administration
- **Torrent Integration**: Availability checking and download management
- **Plex Integration**: Direct integration with Plex Media Server
- **User Management**: Authentication and user preferences

## Performance Considerations
- **Lazy loading**: Code splitting for route-based chunks
- **Image optimization**: Lazy loading and responsive images
- **API caching**: Context-based caching for TMDB and internal APIs
- **Virtual scrolling**: For large lists (ready for implementation)

## Testing Strategy
- **Unit tests**: Component testing with Vitest and React Testing Library
- **Integration tests**: Feature-level testing with full context
- **E2E tests**: Critical user flows (planned)
- **Accessibility tests**: Basic a11y testing (planned)

## Development Workflow
- **Hot module replacement**: Instant feedback during development
- **Type checking**: Real-time TypeScript validation
- **Linting**: ESLint integration with auto-fix on save
- **Formatting**: Prettier integration for consistent code style

## External Integrations
- **TMDB API**: Movie and TV show data retrieval
- **OMDb API**: Rotten Tomatoes ratings (optional)
- **Backend API**: All application data and business logic
- **Service Worker**: Offline capabilities and caching

## Security Patterns
- **JWT authentication**: Token-based auth with automatic refresh
- **Input validation**: Client-side validation with server verification
- **XSS prevention**: Sanitized rendering and safe HTML handling
- **CSRF protection**: SameSite cookies and proper headers

## Accessibility
- **Semantic HTML**: Proper heading hierarchy and landmarks
- **ARIA labels**: Screen reader support for complex components
- **Keyboard navigation**: Full keyboard accessibility
- **Color contrast**: WCAG AA compliance (in progress)

## Browser Support
- **Modern browsers**: Chrome, Firefox, Safari, Edge (last 2 versions)
- **Mobile responsive**: iOS Safari, Chrome Mobile
- **Progressive enhancement**: Graceful degradation for older browsers

## CSS & Styling Architecture

### Utility Classes
The project uses reusable utility classes defined in `src/index.css` to maintain consistency and reduce duplication:

**Card Utilities:**
- `.card-hover-effect` - Standardized card hover styles with orange outline and shadow
- `.card-gradient-overlay` - Standard gradient overlay for card hover effects (from-black/70)
- `.card-gradient-overlay-strong` - Stronger gradient overlay variant (from-black/95 via-black/40)

**Badge Utilities:**
- `.badge-plex-orange` - Orange badge pattern with background, border, and text styling

**Text Utilities:**
- `.text-shadow-outline` - Text shadow for rank overlays on cards

**Button Utilities:**
- `.icon-button` - Standard circular icon button (10px) with hover effects
- `.icon-button-small` - Small icon button (8px) with backdrop blur and border

**Grid Utilities:**
- `.responsive-media-grid` - Responsive grid layout for media cards (2-6 columns based on breakpoint)

**Sticky shelf headers (Home/Discover, PLX-330):**
- A shelf's header is plain CSS `position: sticky` inside its own shelf: root gets `.shelf-section`, the header row `.shelf-sticky-header` as its **direct child**, and the page wraps shelves in `.shelf-stack` (not `space-y-*`). The list sections do this for you with `stickyHeader`; `useStuckShelfHeaders()` on the page only toggles the pinned backdrop.
- For the next header to push the previous one out, shelves must touch: never give the sticky header a `mb-*` or the shelf a margin/padding-bottom. A sticky element's margin box is held inside its parent's content box, so either opens a gap where the push should be. Spacing is the `::after` spacer and the header's next sibling's margin-top.

### Tailwind Configuration
- **Colors**: Extended Plex theme colors including `orange-light` and `orange-hover` variants
- **Z-Index**: Standardized z-index scale (`z-card-badge`, `z-card-overlay`, `z-card-indicator`, `z-header`, `z-dropdown`)
- **Animations**: Keyframes defined in Tailwind config (`fadeInUp`, `slideInRight`, `slide-in-right`, `shimmer`, `rainbow-flow`)

### CSS Variables
CSS custom properties defined in `:root` for theme colors used in pseudo-elements:
- `--plex-orange`, `--plex-orange-light`, `--plex-orange-hover`, `--plex-black`

### Best Practices
- **Use utility classes** instead of duplicating className strings
- **Prefer Tailwind classes** over inline styles when possible
- **Use semantic z-index classes** from Tailwind config instead of arbitrary values
- **Leverage CSS variables** for colors in pseudo-elements (sliders, etc.)

## Troubleshooting
- **Build issues**: Check Vite configuration and TypeScript errors
- **Routing problems**: Verify React Router configuration and base path
- **State issues**: Check Context providers and hook dependencies
- **Styling problems**: Review Tailwind configuration and CSS conflicts
- **Utility class issues**: Check `src/index.css` for available utility classes

## Adding New Homepage Sections

### Overview
The homepage is composed of configurable sections that can be enabled/disabled and reordered through admin settings. Each section follows a consistent pattern for integration.

### Step-by-Step Implementation Guide

#### 1. Frontend Component Integration

**A. Update RequestPage.tsx** (`src/features/requests/pages/RequestPage.tsx`)
```typescript
// 1. Add component import
import YourNewSection from '../../your-feature/components/YourNewSection';

// 2. Add setting to useSettings destructuring
const {
  // ... existing settings
  isYourNewSectionEnabled, // Add your new flag
} = useSettings();

// 3. Add section filtering logic in isSectionEnabled function
case 'your-section-id':
  return isSectionEnabled('your-section-id') && isYourNewSectionEnabled;

// 4. Add component rendering in renderSection function
case 'your-section-id':
  return <YourNewSection key={sectionId} title={getSectionTitle('your-section-id')} />;
```

**B. Update SettingsContext.tsx** (`src/shared/contexts/SettingsContext.tsx`)
```typescript
// 1. Add interface property
export interface PublicSettings {
  // ... existing settings
  enable_your_new_section?: string;
}

// 2. Add context type property
interface SettingsContextType {
  // ... existing properties
  isYourNewSectionEnabled: boolean;
}

// 3. Add computed boolean flag
const isYourNewSectionEnabled = settings.enable_your_new_section === 'true';

// 4. Add to context value export
const contextValue: SettingsContextType = {
  // ... existing values
  isYourNewSectionEnabled,
};

// 5. Add default value for error fallback (optional)
setSettings({
  // ... existing defaults
  enable_your_new_section: 'true'
});
```

#### 2. Backend API Development

**A. Create API Endpoint** (if needed)
```typescript
// Example: backend/src/features/your-feature/routes/your-feature.ts
router.get('/your-endpoint', async (_req, res) => {
  try {
    // Check cache first
    const cachedData = await apiCacheService.getCachedResponse('your-cache-key');
    if (cachedData) {
      return res.json(cachedData);
    }

    // Fetch and process data
    const data = await fetchYourData();

    // Cache the results
    await apiCacheService.setCachedResponse('your-cache-key', data, 3600);

    res.json(data);
  } catch (error) {
    console.error('Error fetching your data:', error);
    res.status(500).json({ error: 'Failed to fetch your data' });
  }
});
```

**B. Update Cache Service** (`backend/src/features/admin/services/apiResponseCacheService.ts`)
```typescript
// Add your cache type to the generateCacheKey method
switch (cacheType) {
  case 'trending':
  case 'in_theaters':
  case 'streaming':
  case 'streaming-tv':
  case 'your-cache-key':  // Add your cache type here
  case 'recently_added_plex':
    return cacheType;
  // ... rest of cases
}
```

#### 3. Database Migration

**Create Migration File** (`backend/src/shared/database/db/migrations/XXX_add_your_section_setting.sql`)
```sql
-- Add setting for enabling/disabling your section
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('enable_your_new_section', 'true', 'Enable your new section on homepage', 'ui_features', false)
ON CONFLICT (key) DO NOTHING;

-- Add section title setting
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('section_title_your_section', 'Your Section Title', 'Title for your section', 'section_config', false)
ON CONFLICT (key) DO NOTHING;

-- Update homepage section order to include your section
UPDATE settings
SET value = '["pending-approvals", "ready-for-download", "user-requests", "featured-movies", "in-theaters", "streaming", "streaming-tv", "your-section-id", "recently-added", "request-stats"]'
WHERE key = 'homepage_section_order';
```

#### 4. Backend Settings Integration

**Update Admin Settings Route** (`backend/src/features/admin/routes/settings.ts`)

**A. Add to Settings Filter** (appears in 2 locations around lines 56 and 392)
```typescript
const enabledSettings = settings.filter(s =>
  s.key.includes('enable_request_statistics') ||
  s.key.includes('enable_trending_movies') ||
  s.key.includes('enable_in_theaters') ||
  s.key.includes('enable_streaming_movies') ||
  s.key.includes('enable_streaming_tv_shows') ||
  s.key.includes('enable_your_new_section') ||  // Add this line
  s.key.includes('enable_recently_added') ||
  s.key.includes('enable_torrent_search')
);
```

**B. Add Section Mapping Logic** (appears in 2 locations around lines 68 and 402)
```typescript
if (setting.key.includes('enable_request_statistics')) sectionId = 'request-stats';
else if (setting.key.includes('enable_trending_movies')) sectionId = 'featured-movies';
else if (setting.key.includes('enable_in_theaters')) sectionId = 'in-theaters';
else if (setting.key.includes('enable_streaming_movies')) sectionId = 'streaming';
else if (setting.key.includes('enable_streaming_tv_shows')) sectionId = 'streaming-tv';
else if (setting.key.includes('enable_your_new_section')) sectionId = 'your-section-id';  // Add this line
else if (setting.key.includes('enable_recently_added')) sectionId = 'recently-added';
```

**C. Add Switch Case for Updates** (around line 146)
```typescript
switch (sectionId) {
  case 'featured-movies':
    settingKey = 'enable_trending_movies';
    break;
  case 'in-theaters':
    settingKey = 'enable_in_theaters';
    break;
  case 'streaming':
    settingKey = 'enable_streaming_movies';
    break;
  case 'streaming-tv':
    settingKey = 'enable_streaming_tv_shows';
    break;
  case 'your-section-id':           // Add this case
    settingKey = 'enable_your_new_section';
    break;
  case 'recently-added':
    settingKey = 'enable_recently_added';
    break;
  // ... other cases
}
```

### Naming Conventions

- **Section ID**: Use kebab-case (e.g., `'streaming-tv'`, `'featured-movies'`)
- **Database Setting**: Use snake_case with `enable_` prefix (e.g., `'enable_streaming_tv_shows'`)
- **Cache Key**: Use kebab-case matching section ID (e.g., `'streaming-tv'`)
- **Component Name**: Use PascalCase (e.g., `StreamingTVShows`)

### Testing Checklist

After implementation, verify:
- [ ] Section appears on homepage when enabled
- [ ] Section can be toggled on/off in admin settings
- [ ] Section appears in correct position based on homepage_section_order
- [ ] API endpoint responds correctly
- [ ] Caching works properly
- [ ] Database migration applied successfully
- [ ] Settings API includes new section in sectionEnabled object

### Common Issues

1. **Missing from Settings**: Ensure setting is added to filter in both locations in settings.ts
2. **Section Not Rendering**: Check SettingsContext boolean flag and RequestPage integration
3. **API Errors**: Verify cache type is added to apiResponseCacheService.ts
4. **Import Errors**: Check import paths, especially for configHelper (use default import)

## Future Improvements
- **React Query**: For advanced server state management
- **React Suspense**: For better loading states
- **Web Workers**: For heavy computations
- **PWA features**: Enhanced offline capabilities
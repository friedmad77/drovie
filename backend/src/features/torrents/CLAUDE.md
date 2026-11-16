# Bulk torrent search architecture

Loaded when you work in `features/torrents/`.

## Bulk Torrent Search Architecture

### Overview
The bulk torrent search system has been refactored from a monolithic "god class" (1,431 lines) into a modular, service-oriented architecture with clear separation of concerns.

### Service Decomposition (PLX-176)

**Main Orchestrator:**
- **`bulkSearchService.ts`** (589 lines) - Coordinates workflow between specialized services
  - Manages search queue and batch processing
  - Orchestrates service interactions
  - Handles error recovery and logging
  - Maintains public API (no breaking changes)

**Specialized Services:**

1. **`bulkOperationRepository.ts`** (455 lines) - Database Layer
   - All CRUD operations for `bulk_torrent_operations` table
   - Request fetching (movies + TV episodes with joins)
   - Filtering and scoring decision storage
   - Torrent availability logging
   - Atomic JSONB updates to prevent race conditions
   - Repository pattern for data access abstraction

2. **`progressBroadcaster.ts`** (111 lines) - SSE Events
   - Server-Sent Events broadcasting for real-time updates
   - Search progress notifications
   - Transfer progress tracking
   - Completion and error event handling
   - Clean abstraction over `sseManager`

3. **`torrentSearchService.ts`** (329 lines) - Jackett Integration
   - Jackett API client for torrent searches
   - Individual request searching (movies & TV episodes)
   - Season pack torrent discovery
   - Torrent scoring and best selection algorithm
   - Rate limiting with configurable delays
   - Integration with `torrentFilteringService` and `torrentScoringService`

4. **`tvShowGroupingService.ts`** (260 lines) - TV Show Logic
   - TV show episode grouping by show/season
   - Season pack detection and decision logic
   - TMDB air date verification
   - Minimum episode threshold management
   - Season pack search orchestration

### Architecture Benefits

**Single Responsibility Principle:**
- Each service has one clear, focused purpose
- Easier to understand and modify
- Reduced coupling between concerns

**Testability:**
- Services can be independently unit tested
- Dependency injection via singleton pattern
- Mock-friendly interfaces

**Maintainability:**
- Changes isolated to specific services
- Clear boundaries between responsibilities
- 59% reduction in main service size

**Reusability:**
- Services composable in different contexts
- Shared services (filtering, scoring) reused across operations
- Clean APIs for service interaction

### Data Flow

```
Client Request
    ↓
bulkSearchService (Orchestrator)
    ↓
├─→ bulkOperationRepository.createOperation()
├─→ bulkOperationRepository.fetchRequests()
├─→ tvShowGroupingService.detectTVShowGroupings()
├─→ tvShowGroupingService.processSeasonPacksForGroupings()
│       ↓
│   torrentSearchService.searchForSeasonPack()
│   torrentScoringService.scoreTorrents()
│
└─→ Queue Processing Loop (batched):
    ├─→ torrentSearchService.searchForRequest()
    │       ↓
    │   Jackett API → torrentFilteringService
    │
    ├─→ torrentSearchService.selectBestTorrent()
    │       ↓
    │   torrentScoringService.scoreTorrents()
    │
    ├─→ bulkOperationRepository.storeScoringDecisions()
    ├─→ bulkOperationRepository.storeFilteringDecisions()
    ├─→ bulkOperationRepository.logAvailability()
    ├─→ bulkOperationRepository.updateOperation()
    └─→ progressBroadcaster.broadcastSearchProgress()
```

### Integration Points

**Existing Services Used:**
- `torrentFilteringService` - Content matching and filtering
- `torrentScoringService` - Quality scoring algorithm
- `settingsService` - Configuration management
- `emailService` - Admin notifications
- `pushNotificationService` - Push notifications
- `sseManager` - Real-time event broadcasting

**Database Tables:**
- `bulk_torrent_operations` - Operation state and results
- `requests` - Movie/TV episode requests
- `tv_shows` - TV show metadata
- `torrent_availability_logs` - Search history

### Performance Characteristics

**Concurrency:**
- Configurable batch size (`torrent_bulk_concurrent_searches`)
- Parallel processing within batches
- Rate limiting between batches (500ms default delay)

**Scalability:**
- Stateless service design (singleton pattern)
- Database-backed state (no in-memory state)
- SSE for real-time updates without polling

**Error Handling:**
- Per-request error isolation
- Operation-level error recovery
- Comprehensive logging at each layer

### Monitoring & Debugging

**Logging:**
- Service-specific loggers for each component
- Debug-level logs for detailed troubleshooting
- Structured logging for operations

**SSE Events:**
- Real-time progress updates during search
- Completion notifications
- Error event broadcasting

**Database Inspection:**
- Operation results stored in JSONB
- Detailed filtering and scoring decisions
- Complete audit trail in `execution_log`

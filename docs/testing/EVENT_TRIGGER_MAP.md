# EventBus Trigger Map

Complete guide to every user action and system event that triggers EventBus events.

---

## Event 1: `plex:availability-changed`

### When It Fires
- **Background Scheduler**: Runs automatically every N minutes (configurable in admin settings)
- **Manual Trigger**: Admin clicks "Check Now" button in settings
- **App Startup**: When polling service starts (if scheduler is enabled)

### Trigger Source
**File**: `src/shared/services/plexAvailabilityPollingService.ts:99-104`

```typescript
dispatchPlexAvailabilityChanged({
  transitionedToAvailable: 5,     // How many became available
  totalChecked: 20,                 // Total requests checked
  timestamp: new Date(),
  checkType: 'scheduled' | 'manual' | 'startup'
});
```

### How to Trigger It Manually

#### Method 1: Wait for Background Scheduler
1. Open the app and log in as admin
2. Go to Settings → Scheduler Settings
3. Enable scheduler with short interval (e.g., 5 minutes)
4. Wait for the interval to pass
5. Monitor console: `__EVENTBUS_DEBUG__.monitor('plex:availability-changed')`

#### Method 2: Use Backend API (if available)
```bash
# Trigger manual availability check via API
curl -X POST http://localhost:3001/api/plex-availability/check \
  -H "Authorization: Bearer YOUR_TOKEN"
```

### Who Listens
- `PendingApprovals.tsx` - Refreshes request lists
- `UserRequests.tsx` - Refreshes user's requests
- Any component using `usePlexAvailabilityEvents()`

### User Experience
- Request status changes from "wanted" → "available"
- Movie appears in "Recently Added" section
- User receives email notification (if enabled)

---

## Event 2: `request:changed`

### When It Fires
Three scenarios trigger this event:

### Scenario A: Adding a Movie Request
**User Action**: Click "Request Movie" button after searching

**Trigger Location**: `src/shared/contexts/RequestContext.tsx:77-81`
```typescript
EventBus.emit('request:changed', {
  changeType: 'add',
  requestId: newRequest.id,
  timestamp: Date.now()
});
```

**Steps to Trigger**:
1. Go to homepage or search page
2. Search for a movie (e.g., "The Matrix")
3. Click "Request Movie" button on any movie card
4. Fill out request form and submit
5. Event fires immediately after API response

**Monitor**:
```javascript
__EVENTBUS_DEBUG__.monitor('request:changed');
// Now request a movie...
```

---

### Scenario B: Updating Request Status
**User Action**: Admin changes request status (pending → approved, approved → downloaded, etc.)

**Trigger Location**: `src/shared/contexts/RequestContext.tsx:141-145`
```typescript
EventBus.emit('request:changed', {
  changeType: 'update',
  requestId: id,
  timestamp: Date.now()
});
```

**Steps to Trigger** (Admin Only):
1. Log in as admin
2. Go to Admin Panel or any request list
3. Find a request with status "pending" or "wanted"
4. Click the status dropdown
5. Select new status (e.g., "approved")
6. Event fires after status update completes

**Monitor**:
```javascript
__EVENTBUS_DEBUG__.monitor('request:changed');
// Now update a request status...
```

---

### Scenario C: Deleting a Request
**User Action**: User or admin deletes a request

**Trigger Location**: `src/shared/contexts/RequestContext.tsx:161-165`
```typescript
EventBus.emit('request:changed', {
  changeType: 'delete',
  requestId: id,
  timestamp: Date.now()
});
```

**Steps to Trigger**:
1. Navigate to "Your Requests" page (or admin panel)
2. Find one of your requests (or any request as admin)
3. Click the delete/trash icon or "Remove" button
4. Confirm deletion
5. Event fires after successful deletion

**Monitor**:
```javascript
__EVENTBUS_DEBUG__.monitor('request:changed');
// Now delete a request...
```

---

### Who Listens
- `PendingApprovals.tsx` - Refreshes admin view
- `UserRequests.tsx` - Refreshes user's request list
- `RequestStats.tsx` - Updates statistics
- Any component subscribed to user request changes

### User Experience
- Request appears/disappears from lists
- Stats counters update
- UI reflects new status immediately

---

## Event 3: `request:movie-availability-update`

### When It Fires
When the system detects a movie is now available on Plex (separate from request status)

**Trigger Location**: Backend emits this, frontend listens in `RequestContext.tsx:256`
```typescript
EventBus.on('request:movie-availability-update', (event) => {
  const { movieId, isAvailable } = event;
  // Updates movie.isAvailableOnPlex flag in requests
});
```

### How to Trigger (Advanced)
This is primarily triggered by backend when Plex library scans complete.

**Simulate via Console** (for testing):
```javascript
// Manually dispatch for testing
EventBus.emit('request:movie-availability-update', {
  movieId: 550,  // Fight Club TMDB ID
  isAvailable: true,
  timestamp: Date.now()
});
```

### Who Listens
- `RequestContext.tsx` - Updates `movie.isAvailableOnPlex` flag
- Affects badge display on movie cards

### User Experience
- Green "Available on Plex" badge appears on movie cards
- "Watch on Plex" button becomes available

---

## Event 4: `cache:recently-added-updated`

### When It Fires
When recently added Plex content changes (new movies added to server)

**Trigger Location**: `src/shared/utils/cacheBusting.ts:72`

Triggered by: `handleRequestStatusChange()` when status changes to "available"

### How It Works
```typescript
// Called from RequestContext when status updates
handleRequestStatusChange(requestId, 'wanted', 'available');
  ↓
// Inside cacheBusting.ts
if (newStatus === 'available') {
  EventBus.emit('cache:recently-added-updated', {
    timestamp: Date.now(),
    payload: {
      newMovieCount: 1,
      affectedRequestIds: [requestId]
    }
  });
}
```

### Steps to Trigger
1. Monitor the event:
   ```javascript
   __EVENTBUS_DEBUG__.monitor('cache:recently-added-updated');
   ```
2. As admin, change a request status to "available":
   - Go to admin panel
   - Find a request with status "wanted" or "acquiring"
   - Update status to "available"
3. Event fires immediately

### Cross-Tab Feature
**Special**: This event broadcasts to ALL open tabs via localStorage!

**Test Cross-Tab**:
1. Open Tab 1 and Tab 2 to http://localhost:3000/plex/
2. In Tab 1 console:
   ```javascript
   __EVENTBUS_DEBUG__.monitor('cache:recently-added-updated');
   ```
3. In Tab 2: Change a request status to "available"
4. Check Tab 1 console - you'll see the event!

### Who Listens
- `RecentlyAddedMovies.tsx` - Refreshes "Recently Added" section
- `RecentlyAddedTVShows.tsx` - Refreshes TV recently added
- `MovieCacheContext.tsx` - Invalidates TMDB cache

### User Experience
- "Recently Added" section updates immediately
- Shows new movies without page refresh
- Works across multiple browser tabs

---

## Event 5: `section:config-refresh`

### When It Fires
When admin saves homepage section configuration changes

**Trigger Location**: `src/features/settings/hooks/useSectionConfigRefresh.ts:16-18`

### Steps to Trigger (Admin Only)
1. Monitor the event:
   ```javascript
   __EVENTBUS_DEBUG__.monitor('section:config-refresh');
   ```
2. Log in as admin
3. Navigate to Settings → Section Management
4. Make changes:
   - Reorder sections (drag and drop)
   - Toggle section visibility (enable/disable)
   - Change section titles
5. Click "Save Changes" button
6. Event fires after successful save

### Trigger Code
```typescript
const { triggerRefresh } = useSectionConfigRefresh();

const handleSave = async () => {
  await saveSections();
  triggerRefresh(); // Emits the event
};
```

### Who Listens
- `useSectionConfig.ts:122-126` - Refetches section configuration
- `RequestPage.tsx` - Reorders/shows/hides sections
- Any component using section configuration

### User Experience
- Homepage sections reorder immediately
- Sections appear/disappear based on settings
- No page refresh required
- Changes visible to all users immediately

---

## Quick Reference Table

| Event | Trigger Action | User Type | Easiest Test |
|-------|---------------|-----------|--------------|
| **plex:availability-changed** | Background scheduler runs | Any | Wait 5-30 mins |
| **request:changed** (add) | Click "Request Movie" | Any | Search + Request |
| **request:changed** (update) | Change request status | Admin | Update status |
| **request:changed** (delete) | Delete a request | Any | Delete your request |
| **request:movie-availability-update** | Movie added to Plex | Backend | Simulate in console |
| **cache:recently-added-updated** | Request → available | Admin | Update to available |
| **section:config-refresh** | Save section settings | Admin | Change section order |

---

## Testing Workflow

### Complete Test Script
Run this in browser console for comprehensive testing:

```javascript
console.clear();
console.log('🧪 EventBus Complete Test\n');

// Enable full debug mode
__EVENTBUS_DEBUG__.setDebug(true);

// Monitor all events
const monitors = [
  'plex:availability-changed',
  'cache:recently-added-updated',
  'section:config-refresh',
  'request:changed',
  'request:movie-availability-update'
].map(eventName => {
  console.log(`📡 Monitoring: ${eventName}`);
  return {
    name: eventName,
    stop: __EVENTBUS_DEBUG__.monitor(eventName)
  };
});

console.log('\n✅ All events are being monitored!');
console.log('📝 Now perform actions in the app and watch events fire.');
console.log('\nTo stop all monitoring:');
console.log('monitors.forEach(m => m.stop())');
```

### Action Checklist

Use this checklist to manually trigger each event:

- [ ] **Request a movie** → Fires `request:changed` (add)
- [ ] **Update request status** (admin) → Fires `request:changed` (update)
- [ ] **Delete a request** → Fires `request:changed` (delete)
- [ ] **Change status to available** (admin) → Fires `cache:recently-added-updated`
- [ ] **Reorder homepage sections** (admin) → Fires `section:config-refresh`
- [ ] **Wait for scheduler** → Fires `plex:availability-changed`

### Verify Each Event

After each action:
1. Check console for event log
2. Run `__EVENTBUS_DEBUG__.printHistory()`
3. Verify payload structure
4. Confirm UI updates correctly

---

## Event Flow Diagrams

### Movie Request Flow
```
User clicks "Request Movie"
         ↓
RequestContext.addRequest()
         ↓
EventBus.emit('request:changed', { changeType: 'add' })
         ↓
    ┌────┴────┬────────┬─────────┐
    ↓         ↓        ↓         ↓
PendingApprovals  UserRequests  RequestStats  (Other listeners)
    ↓         ↓        ↓         ↓
All components refresh their data
```

### Status Update Flow
```
Admin changes status to "available"
         ↓
RequestContext.updateRequestStatus()
         ↓
EventBus.emit('request:changed', { changeType: 'update' })
         ↓
handleRequestStatusChange(id, old, new)
         ↓
EventBus.emit('cache:recently-added-updated')
         ↓
    ┌────┴────┬────────┬─────────┐
    ↓         ↓        ↓         ↓
RecentlyAdded  MovieCache  (Cross-tab via localStorage)
    ↓         ↓        ↓         ↓
All tabs refresh recently added content
```

---

## Debug Tips

### View Active Listeners
```javascript
__EVENTBUS_DEBUG__.getInfo();
// Shows which events have active listeners
```

### Check Listener Count
```javascript
__EVENTBUS_DEBUG__.listenerCount('request:changed');
// Returns number of active listeners
```

### View Full History
```javascript
__EVENTBUS_DEBUG__.printHistory();
// Pretty-printed table of all recent events
```

### Test Event Emission
```javascript
// Manually emit test event
EventBus.emit('request:changed', {
  changeType: 'add',
  requestId: 'test-123',
  timestamp: Date.now()
});
```

---

## Common Issues

### Event Not Firing
1. Check if component is mounted
2. Verify listener count: `__EVENTBUS_DEBUG__.listenerCount('event-name')`
3. Enable debug mode: `__EVENTBUS_DEBUG__.setDebug(true)`

### Event Fires But No UI Update
1. Check if listener callback has errors
2. Verify component's refetch logic
3. Check React dev tools for re-renders

### Cross-Tab Not Working
1. Verify both tabs are same origin
2. Check browser localStorage permissions
3. Only `cache:recently-added-updated` supports cross-tab

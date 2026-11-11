# EventBus Testing Plan

## Prerequisites
- ✅ Frontend build successful (`npm run build`)
- ⏳ Development server running (`npm run dev`)
- ⏳ Browser console open (F12 or Cmd+Option+I)
- ⏳ Navigate to http://localhost:3000/plex/

---

## Test Suite 1: Debug Tools Verification

### Test 1.1: Debug API Initialization
**Steps:**
1. Open browser console
2. Look for welcome message: "🔧 EventBus Debug Tools Available"
3. Type: `__EVENTBUS_DEBUG__`

**Expected Result:**
```javascript
{
  setDebug: ƒ,
  getHistory: ƒ,
  clearHistory: ƒ,
  listenerCount: ƒ,
  clearAll: ƒ,
  clear: ƒ,
  printHistory: ƒ,
  monitor: ƒ,
  getInfo: ƒ
}
```

**Status:** ⏳ Pending

---

### Test 1.2: Event Information
**Steps:**
1. In console, run: `__EVENTBUS_DEBUG__.getInfo()`

**Expected Result:**
- Shows all 5 event types
- Shows listener counts for each
- Green circles (🟢) for events with active listeners

**Status:** ⏳ Pending

---

### Test 1.3: Enable Debug Logging
**Steps:**
1. Run: `__EVENTBUS_DEBUG__.setDebug(true)`
2. Navigate around the app

**Expected Result:**
- Console logs every event emission
- Format: `[EventBus] Emitting 'event-name' to N listeners`

**Status:** ⏳ Pending

---

## Test Suite 2: Plex Availability Events

### Test 2.1: Listen for Availability Changes
**Steps:**
1. Run: `const stop = __EVENTBUS_DEBUG__.monitor('plex:availability-changed')`
2. Wait for background scheduler to run (or trigger manually if admin)
3. Run: `stop()` when done

**Expected Result:**
- Console logs event when Plex availability checker completes
- Payload shows `transitionedToAvailable`, `totalChecked`, `timestamp`, `checkType`

**Status:** ⏳ Pending

**Note:** This event only fires when the background scheduler runs or admin manually triggers availability check.

---

## Test Suite 3: User Request Events

### Test 3.1: Add Request Event
**Steps:**
1. Run: `const stop = __EVENTBUS_DEBUG__.monitor('request:changed')`
2. Search for a movie (e.g., "Fight Club")
3. Click "Request Movie" button
4. Run: `stop()`

**Expected Result:**
- Event fires when request is created
- Payload: `{ changeType: 'add', requestId: '123', timestamp: 1234567890 }`
- `PendingApprovals` and `UserRequests` components refresh

**Status:** ⏳ Pending

---

### Test 3.2: Update Request Status Event
**Steps:**
1. Run: `const stop = __EVENTBUS_DEBUG__.monitor('request:changed')`
2. As admin, change a request status (pending → approved)
3. Run: `stop()`

**Expected Result:**
- Event fires with `changeType: 'update'`
- Request list refreshes across all components

**Status:** ⏳ Pending

---

### Test 3.3: Delete Request Event
**Steps:**
1. Run: `const stop = __EVENTBUS_DEBUG__.monitor('request:changed')`
2. Delete a request (admin or your own)
3. Run: `stop()`

**Expected Result:**
- Event fires with `changeType: 'delete'`
- Request disappears from all lists

**Status:** ⏳ Pending

---

## Test Suite 4: Cache Busting Events

### Test 4.1: Recently Added Cache Update
**Steps:**
1. Run: `const stop = __EVENTBUS_DEBUG__.monitor('cache:recently-added-updated')`
2. Change a request status to "available" (simulates movie added to Plex)
3. Run: `stop()`

**Expected Result:**
- Event fires when request becomes available
- Payload includes `newMovieCount` and `affectedRequestIds`
- "Recently Added" section refreshes (if visible)

**Status:** ⏳ Pending

---

### Test 4.2: Cross-Tab Communication
**Steps:**
1. Open two browser tabs to http://localhost:3000/plex/
2. In Tab 1, run: `const stop = __EVENTBUS_DEBUG__.monitor('cache:recently-added-updated')`
3. In Tab 2, trigger a cache bust event (change request status to available)
4. Check Tab 1 console

**Expected Result:**
- Tab 1 receives the event from Tab 2 via localStorage
- Console shows event in Tab 1 even though it originated in Tab 2

**Status:** ⏳ Pending

**Note:** This tests cross-tab synchronization feature.

---

## Test Suite 5: Section Config Events

### Test 5.1: Section Config Refresh (Admin Only)
**Steps:**
1. Run: `const stop = __EVENTBUS_DEBUG__.monitor('section:config-refresh')`
2. Go to Settings → Section Management
3. Reorder homepage sections or toggle visibility
4. Click "Save"
5. Run: `stop()`

**Expected Result:**
- Event fires when settings are saved
- Payload includes `timestamp` and optional `action`
- Homepage sections reorder/appear/disappear immediately

**Status:** ⏳ Pending

---

## Test Suite 6: Event History

### Test 6.1: View Event History
**Steps:**
1. Navigate around the app for ~30 seconds (search movies, add requests, etc.)
2. Run: `__EVENTBUS_DEBUG__.printHistory()`

**Expected Result:**
- Console shows formatted table of recent events
- Each entry shows: index, event name, timestamp
- Expandable to see payload details
- Max 50 events stored (FIFO)

**Status:** ⏳ Pending

---

### Test 6.2: Clear Event History
**Steps:**
1. Run: `__EVENTBUS_DEBUG__.printHistory()` (should have events)
2. Run: `__EVENTBUS_DEBUG__.clearHistory()`
3. Run: `__EVENTBUS_DEBUG__.printHistory()` again

**Expected Result:**
- First call shows events
- After clear, shows: "📭 Event history is empty"

**Status:** ⏳ Pending

---

## Test Suite 7: Backward Compatibility

### Test 7.1: Legacy Hook Still Works
**Steps:**
1. Navigate to a page using `usePlexAvailabilityEvents` (e.g., PendingApprovals)
2. Check console for errors
3. Trigger a Plex availability change

**Expected Result:**
- No console errors
- Component still receives events
- Backward compatibility maintained

**Status:** ⏳ Pending

---

### Test 7.2: RequestContext Events Work
**Steps:**
1. Add a movie request
2. Update a request status
3. Delete a request

**Expected Result:**
- All operations work identically to before
- No console errors
- UI updates correctly

**Status:** ⏳ Pending

---

## Test Suite 8: Performance & Stability

### Test 8.1: Memory Leaks Check
**Steps:**
1. Open Performance tab in DevTools
2. Take heap snapshot
3. Navigate around app extensively (add/remove requests, open/close modals)
4. Return to homepage
5. Force garbage collection (DevTools)
6. Take another heap snapshot
7. Compare

**Expected Result:**
- EventBus listeners cleaned up properly
- No significant memory growth
- Detached DOM nodes minimal

**Status:** ⏳ Pending

---

### Test 8.2: Rapid Event Firing
**Steps:**
1. Run in console:
```javascript
for (let i = 0; i < 100; i++) {
  __EVENTBUS_DEBUG__.monitor('request:changed');
}
// This creates 100 listeners
__EVENTBUS_DEBUG__.listenerCount('request:changed'); // Should show 100
```
2. Trigger a request change
3. Check performance

**Expected Result:**
- All 100 listeners fire
- No lag or performance issues
- No console errors

**Status:** ⏳ Pending

---

## Test Suite 9: Error Handling

### Test 9.1: Listener Error Doesn't Break Others
**Steps:**
1. Run in console:
```javascript
// Add a broken listener
EventBus.on('request:changed', () => {
  throw new Error('Intentional test error');
});

// Add a working listener
EventBus.on('request:changed', () => {
  console.log('✅ This listener still works!');
});
```
2. Trigger a request change

**Expected Result:**
- Error caught and logged: `[EventBus] Error in listener...`
- Other listeners still execute
- App continues functioning

**Status:** ⏳ Pending

---

## Quick Validation Script

Run this in console for a quick smoke test:

```javascript
// Quick validation
console.clear();
console.log('🧪 EventBus Quick Test\n');

const tests = {
  'Debug API exists': typeof window.__EVENTBUS_DEBUG__ !== 'undefined',
  'EventBus import works': typeof window.__EVENTBUS_DEBUG__.getInfo === 'function',
  'Can get history': Array.isArray(window.__EVENTBUS_DEBUG__.getHistory()),
  'Can check listeners': typeof window.__EVENTBUS_DEBUG__.listenerCount('request:changed') === 'number'
};

Object.entries(tests).forEach(([name, passed]) => {
  const icon = passed ? '✅' : '❌';
  console.log(`${icon} ${name}`);
});

console.log('\nActive Listeners:');
window.__EVENTBUS_DEBUG__.getInfo();
```

---

## Test Results Summary

| Suite | Status | Notes |
|-------|--------|-------|
| 1. Debug Tools | ⏳ Pending | - |
| 2. Plex Availability | ⏳ Pending | - |
| 3. User Requests | ⏳ Pending | - |
| 4. Cache Busting | ⏳ Pending | - |
| 5. Section Config | ⏳ Pending | - |
| 6. Event History | ⏳ Pending | - |
| 7. Backward Compat | ⏳ Pending | - |
| 8. Performance | ⏳ Pending | - |
| 9. Error Handling | ⏳ Pending | - |

---

## Known Limitations

1. **Cross-tab events** - Only works when localStorage is available and same-origin
2. **Event history** - Limited to 50 events (FIFO), not persisted across reloads
3. **Debug tools** - Only available in development mode (`import.meta.env.DEV`)

---

## Troubleshooting

### Debug API Not Available
- Ensure you're in development mode (`npm run dev`)
- Check console for errors during app initialization
- Verify `src/main.tsx` imports `./shared/events/eventDebug`

### Events Not Firing
- Enable debug logging: `__EVENTBUS_DEBUG__.setDebug(true)`
- Check listener count: `__EVENTBUS_DEBUG__.listenerCount('event-name')`
- Verify component is mounted and listening

### Cross-Tab Not Working
- Check browser localStorage permissions
- Ensure both tabs are same origin (both localhost:3000)
- Verify EventBus config has `enableCrossTab: true`

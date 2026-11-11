# SSE Manual Testing Guide

## Quick Test (5 minutes)

### 1. Open Browser DevTools
1. Open http://localhost:3000/plex/ in your browser
2. Open DevTools (F12 or Cmd+Option+I)
3. Go to **Console** tab
4. Go to **Network** tab

### 2. Login and Watch Console
1. Login with your Plex credentials
2. **Console Tab** - Look for these log messages:
   ```
   [SSE] User authenticated, establishing connection
   [SSE] Connecting to server events...
   [SSE] Connection opened
   [SSE] Connected to server: {userId: X, timestamp: ...}
   ```

### 3. Verify Network Connection
1. **Network Tab** - Look for request named `events?token=...`
2. Click on it - should show:
   - Status: `200` or `pending` (stays open)
   - Type: `eventsource`
   - Check "EventStream" sub-tab to see live events

### 4. Trigger Test Event (Admin Only)
Open a new terminal and run:
```bash
# Get your auth token from browser localStorage
# Open Console and type: localStorage.getItem('authToken')

TOKEN="YOUR_TOKEN_HERE"

curl -X POST http://localhost:3001/api/sse/test-broadcast \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"event":"request:changed","data":{"test":true,"message":"Manual test broadcast"}}'
```

### 5. Verify Components Are Listening
In Console, you should see:
```
[SSE] Request changed event received: {test: true, message: "Manual test broadcast"}
[SSE] Notifying 6 listener(s) of request:changed
[PendingApprovals] Server event received, refreshing requests...
[UserRequests] Server event received, refreshing requests...
[FeaturedMovies] Server event received, refreshing movies...
[StreamingMovies] Server event received, refreshing movies...
[StreamingTVShows] Server event received, refreshing TV shows...
[FeaturedTVShows] Server event received, refreshing TV shows...
```

---

## Comprehensive Testing Checklist

### ✅ Test 1: Basic Connection
- [ ] Login triggers SSE connection
- [ ] Console shows `[SSE] Connection opened`
- [ ] Network tab shows `events` request with status 200/pending
- [ ] EventStream tab shows `connected` event

### ✅ Test 2: Event Broadcasting
- [ ] Use test-broadcast endpoint to send event
- [ ] Console shows event received
- [ ] All 6 components log "Server event received"

### ✅ Test 3: Multi-Tab Support
- [ ] Open http://localhost:3000/plex/ in Tab 1
- [ ] Login
- [ ] Open http://localhost:3000/plex/ in Tab 2 (already logged in)
- [ ] Trigger test broadcast
- [ ] **Both tabs** should receive the event and log to console

### ✅ Test 4: Automatic Reconnection
**Test A: Network Interruption**
1. Open DevTools Network tab
2. Right-click on `events` request → "Block request URL"
3. Console should show: `[SSE] Connection error`
4. Console should show: `[SSE] Reconnecting in 1000ms (attempt 1)...`
5. Unblock the URL
6. Should reconnect automatically

**Test B: Backend Restart**
1. Stop backend: `cd backend && pkill -f "node.*backend"`
2. Console shows reconnection attempts with backoff: 1s → 2s → 4s → 8s
3. Restart backend: `cd backend && npm run dev`
4. Should reconnect within next backoff interval

### ✅ Test 5: Component Integration
**Verify each component subscribes and responds:**
1. Open homepage http://localhost:3000/plex/
2. Open Console
3. Trigger test broadcast
4. Verify these logs appear:
   - `[PendingApprovals] Server event received, refreshing requests...`
   - `[UserRequests] Server event received, refreshing requests...`
   - `[FeaturedMovies] Server event received, refreshing movies...`
   - `[StreamingMovies] Server event received, refreshing movies...`
   - `[StreamingTVShows] Server event received, refreshing TV shows...`
   - `[FeaturedTVShows] Server event received, refreshing TV shows...`

### ✅ Test 6: Memory Leaks
1. Open Performance Monitor (Chrome: Cmd+Shift+P → "Show Performance Monitor")
2. Watch "JS Heap Size"
3. Navigate between pages for 2-3 minutes
4. Heap size should stabilize (not continuously grow)
5. Check Console - should see cleanup logs when navigating away

### ✅ Test 7: Logout Cleanup
1. Login and verify SSE connection
2. Click Logout
3. Console should show: `[SSE] User not authenticated, disconnecting`
4. Network tab: `events` request should close (status changes to "canceled" or "finished")

### ✅ Test 8: Real Scheduler Event
**This tests the full flow:**
1. Login to Plex request app
2. Request a movie that's NOT available
3. Manually add that movie to your Plex server
4. Wait for scheduler to run (check scheduler interval in settings)
5. Console should show `[SSE] Request changed event received`
6. The request should automatically update to "Available" status

---

## Troubleshooting

### Problem: No SSE connection logs in console
**Check:**
- Is user logged in? (Check `localStorage.getItem('authToken')`)
- Does token exist? (If null, logout and login again)
- Is backend running on http://localhost:3001?
- Check Network tab for failed requests

### Problem: "401 Unauthorized" on SSE connection
**Fix:**
- Token expired - logout and login again
- Token malformed - clear localStorage and login again

### Problem: Connection opens but no events received
**Check:**
- EventStream tab in Network panel - should show events
- Trigger manual test broadcast to verify
- Check backend logs for SSE manager activity

### Problem: Components not refreshing
**Check:**
- Console shows event received but no component logs?
- Component may not be mounted on current page
- Navigate to homepage to load all components

### Problem: Reconnection not working
**Check:**
- Console shows reconnection attempts?
- If stuck, clear localStorage and refresh
- Check if backend is actually running

---

## Expected Backend Logs

When SSE connection is established, backend should log:
```
[SSE] New SSE connection request from user alice (ID: 1)
[SSE] Client connected: <uuid>
```

When test broadcast is sent:
```
[SSE] Admin alice triggering test broadcast: request:changed
[SSE] Broadcasting to 2 clients
```

When client disconnects:
```
[SSE] SSE connection closed for user alice (ID: 1)
```

---

## Performance Metrics

**Expected:**
- Initial connection: < 500ms
- Event propagation: < 100ms (backend → frontend)
- Component refresh trigger: < 50ms
- Memory usage: Stable (no continuous growth)
- Reconnection delay: 1s → 2s → 4s → 8s → 16s → max 30s

---

## Browser Compatibility

Tested and working:
- ✅ Chrome/Edge (EventSource native support)
- ✅ Firefox (EventSource native support)
- ✅ Safari (EventSource native support)

Not supported:
- ❌ IE11 (no EventSource support)

---

## Next Steps After Testing

If all tests pass:
1. Update nginx config for production SSE support
2. Document SSE architecture in CLAUDE.md
3. Deploy to production
4. Monitor SSE connection stats in production

If tests fail:
1. Check browser console for error details
2. Check backend logs for SSE manager errors
3. Verify JWT token is valid and not expired
4. Test with different browser/incognito mode

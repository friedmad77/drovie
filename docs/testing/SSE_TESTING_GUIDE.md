# SSE Implementation Testing Guide

## Phase 5: Testing & Validation Checklist

This document provides a comprehensive testing plan for the Server-Sent Events (SSE) implementation completed in PLX-159.

---

## 1. Basic Connection Testing

### 1.1 Verify SSE Connection on Login
**Goal**: Ensure SSE connection establishes when user authenticates

**Steps**:
1. Open browser DevTools (Console tab)
2. Navigate to http://localhost:3000/plex/
3. Log in with valid credentials
4. **Expected Console Logs**:
   ```
   [SSE] User authenticated, establishing connection
   [SSE] Connecting to server events...
   [SSE] Connection opened
   [SSE] Connected to server: {userId: X, timestamp: ...}
   ```

**Success Criteria**:
- ✅ No 401 Unauthorized errors
- ✅ Connection status shows "opened"
- ✅ All 6 components subscribe successfully

---

### 1.2 Verify Backend SSE Route
**Goal**: Confirm backend accepts SSE connections

**Steps**:
1. In terminal, run: `cd backend && npm run dev`
2. Check backend logs for:
   ```
   New SSE connection request from user <username> (ID: <userId>)
   SSE connection opened for user <username> (ID: <userId>)
   ```

**Success Criteria**:
- ✅ Backend logs connection establishment
- ✅ No authentication errors
- ✅ Heartbeat messages sent every 30 seconds

---

## 2. Event Broadcasting Testing

### 2.1 Test Manual SSE Broadcast (Admin Only)
**Goal**: Verify SSE events reach all connected clients

**Steps**:
1. Log in as admin user
2. Open DevTools Network tab, filter for "events"
3. In terminal, trigger test broadcast:
   ```bash
   curl -X POST http://localhost:3001/api/sse/test-broadcast \
     -H "Authorization: Bearer YOUR_JWT_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"event": "request:changed", "data": {"test": true}}'
   ```

**Expected Console Logs**:
```
[SSE] Request changed event received: {test: true, timestamp: ...}
[PendingApprovals] Server event received, refreshing requests...
[UserRequests] Server event received, refreshing requests...
[FeaturedMovies] Server event received, refreshing movies...
[StreamingMovies] Server event received, refreshing movies...
[StreamingTVShows] Server event received, refreshing TV shows...
[FeaturedTVShows] Server event received, refreshing TV shows...
```

**Success Criteria**:
- ✅ All 6 components log refresh messages
- ✅ Data fetching occurs (check Network tab for API calls)
- ✅ No errors in console

---

### 2.2 Test Scheduler Availability Detection
**Goal**: Verify real availability changes trigger SSE events

**Steps**:
1. Create a test movie request (status: "pending" or "wanted")
2. Manually add the movie to Plex server
3. Wait for scheduler to run (check backend logs)
4. **Expected Backend Logs**:
   ```
   [AvailabilityCheck] Updated request X from 'wanted' to 'available'
   [AvailabilityCheck] Broadcasted SSE event for request X
   ```
5. **Expected Frontend Logs**:
   ```
   [SSE] Request changed event received: {changeType: 'update', requestId: 'X', ...}
   [ReadyForDownload] Server event received, refreshing requests...
   [UserRequests] Server event received, refreshing requests...
   ```

**Success Criteria**:
- ✅ SSE event broadcast from availability service
- ✅ Frontend components refresh automatically
- ✅ UI updates to show new status without manual refresh

---

## 3. Multi-Tab Testing

### 3.1 Test Multiple Browser Tabs
**Goal**: Verify all tabs receive SSE events simultaneously

**Steps**:
1. Open 3 browser tabs to http://localhost:3000/plex/
2. Log in on all tabs
3. Trigger test broadcast (see 2.1)
4. **Expected Behavior**:
   - All 3 tabs show console logs for event received
   - All 3 tabs refresh components simultaneously
   - Backend shows 3 connected clients in stats

**Success Criteria**:
- ✅ All tabs receive events
- ✅ No interference between connections
- ✅ Each tab maintains independent subscription

---

### 3.2 Check SSE Connection Stats (Admin Only)
**Goal**: Verify SSE manager tracks all connections

**Steps**:
1. With multiple tabs open, request stats:
   ```bash
   curl http://localhost:3001/api/sse/stats \
     -H "Authorization: Bearer YOUR_JWT_TOKEN"
   ```

**Expected Response**:
```json
{
  "totalClients": 3,
  "authenticatedClients": 3,
  "anonymousClients": 0,
  "clients": [
    {"id": "uuid1", "userId": 1, "connectedForSeconds": 120},
    {"id": "uuid2", "userId": 1, "connectedForSeconds": 95},
    {"id": "uuid3", "userId": 1, "connectedForSeconds": 45}
  ]
}
```

**Success Criteria**:
- ✅ Client count matches open tabs
- ✅ All clients show authenticated userId
- ✅ Connection durations accurate

---

## 4. Reconnection Testing

### 4.1 Test Automatic Reconnection
**Goal**: Verify SSE reconnects after network interruption

**Steps**:
1. Open DevTools Console
2. In Network tab, enable "Offline" mode
3. Wait 5 seconds
4. Disable "Offline" mode
5. **Expected Console Logs**:
   ```
   [SSE] Connection error: ...
   [SSE] Reconnecting in 1000ms (attempt 1)...
   [SSE] Connecting to server events...
   [SSE] Connection opened
   [SSE] Connected to server: ...
   ```

**Success Criteria**:
- ✅ Exponential backoff reconnection (1s, 2s, 4s, ...)
- ✅ Connection re-establishes automatically
- ✅ All subscriptions restored after reconnection

---

### 4.2 Test Token Expiration Handling
**Goal**: Verify behavior when JWT expires

**Steps**:
1. Log in and establish SSE connection
2. Wait for token to expire (or manually revoke)
3. **Expected Behavior**:
   - SSE connection closes with 401 error
   - User redirected to login page
   - Connection cleanup occurs

**Success Criteria**:
- ✅ Graceful connection closure
- ✅ No infinite reconnection loops
- ✅ Clean logout flow

---

## 5. Component Integration Testing

### 5.1 Verify ReadyForDownload Component
**Goal**: Ensure component refreshes when movie becomes available

**Steps**:
1. Log in as admin
2. Navigate to homepage
3. Verify "Ready for Download" section visible
4. Trigger availability change (see 2.2)
5. **Expected Behavior**:
   - Component shows loading state briefly
   - New available movie appears in section
   - No page refresh required

**Success Criteria**:
- ✅ Component receives SSE event
- ✅ Data refreshes automatically
- ✅ UI updates reflect new status

---

### 5.2 Verify All 6 Components
**Goal**: Test each component independently

**Test Matrix**:

| Component | SSE Event Received | Data Refreshed | UI Updated |
|-----------|-------------------|----------------|------------|
| PendingApprovals | ⬜ | ⬜ | ⬜ |
| UserRequests | ⬜ | ⬜ | ⬜ |
| FeaturedMovies | ⬜ | ⬜ | ⬜ |
| StreamingMovies | ⬜ | ⬜ | ⬜ |
| StreamingTVShows | ⬜ | ⬜ | ⬜ |
| FeaturedTVShows | ⬜ | ⬜ | ⬜ |

**Steps for Each Component**:
1. Trigger SSE test broadcast
2. Check console logs for component-specific message
3. Verify API call in Network tab
4. Confirm UI shows updated data

---

## 6. Memory Leak Testing

### 6.1 Test Subscription Cleanup
**Goal**: Verify no memory leaks from SSE subscriptions

**Steps**:
1. Open Chrome DevTools → Performance/Memory tab
2. Take heap snapshot (baseline)
3. Navigate to homepage (SSE connects)
4. Navigate away from homepage
5. Take second heap snapshot
6. Navigate back to homepage
7. Repeat steps 4-6 ten times
8. Take final heap snapshot
9. Compare snapshots for memory growth

**Success Criteria**:
- ✅ EventSource connections properly closed
- ✅ Subscriptions cleaned up on unmount
- ✅ No listener accumulation
- ✅ Memory usage remains stable

---

### 6.2 Test Component Unmount Cleanup
**Goal**: Verify useEffect cleanup functions execute

**Steps**:
1. Add breakpoint in `useServerEvents.ts` disconnect function
2. Navigate to homepage (SSE connects)
3. Navigate to different page
4. **Expected Behavior**:
   - Disconnect function called
   - EventSource closed
   - All listeners removed

**Success Criteria**:
- ✅ Cleanup function executes on unmount
- ✅ No dangling connections
- ✅ Backend logs connection closure

---

## 7. Performance Testing

### 7.1 Measure SSE Latency
**Goal**: Verify events arrive quickly

**Steps**:
1. In backend, add timestamp to SSE event data
2. In frontend, log time difference on receive
3. Trigger test broadcast
4. Calculate latency: `receivedTime - sentTime`

**Success Criteria**:
- ✅ Latency < 100ms on localhost
- ✅ Latency < 500ms on local network
- ✅ No significant delay between tabs

---

### 7.2 Load Test with Multiple Clients
**Goal**: Test SSE with 50+ concurrent connections

**Steps**:
1. Create test script to open 50 SSE connections
2. Trigger broadcast event
3. Verify all clients receive event
4. Monitor backend CPU/memory usage

**Success Criteria**:
- ✅ All clients receive events
- ✅ Backend handles load gracefully
- ✅ No connection drops
- ✅ CPU/memory within acceptable limits

---

## 8. Error Handling Testing

### 8.1 Test Missing Auth Token
**Goal**: Verify proper error handling for unauthenticated requests

**Steps**:
1. Clear localStorage (remove authToken)
2. Refresh page
3. **Expected Console Logs**:
   ```
   [SSE] No auth token found in localStorage, cannot establish connection
   ```

**Success Criteria**:
- ✅ No connection attempt without token
- ✅ No infinite error loops
- ✅ Clear error message logged

---

### 8.2 Test Backend Unavailable
**Goal**: Verify graceful degradation when backend is down

**Steps**:
1. Stop backend server
2. Refresh frontend
3. **Expected Behavior**:
   - SSE connection fails
   - Reconnection attempts with backoff
   - App remains functional (no crashes)
   - Other features still work

**Success Criteria**:
- ✅ No unhandled promise rejections
- ✅ Exponential backoff prevents spam
- ✅ UI shows no errors to user
- ✅ App degraded but functional

---

## 9. Browser Compatibility Testing

### 9.1 Test Across Browsers
**Goal**: Verify SSE works in all supported browsers

**Test Matrix**:

| Browser | Version | SSE Connect | Events Received | Reconnect Works |
|---------|---------|-------------|-----------------|-----------------|
| Chrome | Latest | ⬜ | ⬜ | ⬜ |
| Firefox | Latest | ⬜ | ⬜ | ⬜ |
| Safari | Latest | ⬜ | ⬜ | ⬜ |
| Edge | Latest | ⬜ | ⬜ | ⬜ |

**Steps**:
1. Open app in each browser
2. Complete basic connection test (1.1)
3. Test event broadcast (2.1)
4. Test reconnection (4.1)

---

## 10. Production Readiness Checklist

### 10.1 Configuration Verification
- ⬜ JWT_SECRET properly configured
- ⬜ SSE route registered in backend
- ⬜ CORS settings allow SSE
- ⬜ Nginx configured for SSE (if applicable)

### 10.2 Logging Verification
- ⬜ SSE connections logged at INFO level
- ⬜ SSE errors logged at ERROR level
- ⬜ Debug logs use DEBUG level (off in production)

### 10.3 Security Verification
- ⬜ Token passed via query parameter (documented limitation)
- ⬜ HTTPS enforced in production
- ⬜ No sensitive data in SSE events
- ⬜ Rate limiting configured (if needed)

### 10.4 Monitoring Setup
- ⬜ SSE connection metrics tracked
- ⬜ Event broadcast metrics tracked
- ⬜ Error rates monitored
- ⬜ Alerts configured for failures

---

## Common Issues & Solutions

### Issue: 401 Unauthorized on SSE connection
**Solution**: Check `localStorage.getItem('authToken')` exists and is valid JWT

### Issue: No events received
**Solution**: Verify subscription in useEffect with proper dependencies

### Issue: Memory leak detected
**Solution**: Ensure useEffect returns cleanup function that calls unsubscribe()

### Issue: Connection keeps dropping
**Solution**: Check heartbeat interval (30s), verify network stability

### Issue: Events delayed or missing
**Solution**: Check SSE Manager broadcast implementation, verify no buffering

---

## Test Results Summary

### Manual Testing Completed
- [ ] Basic Connection (1.1, 1.2)
- [ ] Event Broadcasting (2.1, 2.2)
- [ ] Multi-Tab (3.1, 3.2)
- [ ] Reconnection (4.1, 4.2)
- [ ] Component Integration (5.1, 5.2)
- [ ] Memory Leaks (6.1, 6.2)
- [ ] Performance (7.1, 7.2)
- [ ] Error Handling (8.1, 8.2)
- [ ] Browser Compatibility (9.1)
- [ ] Production Readiness (10.1-10.4)

### Issues Found
_Document any issues discovered during testing_

### Resolution Status
_Track fixes for issues found_

---

**Testing Date**: _____________
**Tested By**: _____________
**Environment**: Local Development / Staging / Production
**Status**: 🟡 In Progress / 🟢 Passed / 🔴 Failed

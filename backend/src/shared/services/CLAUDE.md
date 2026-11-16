# Server-Sent Events (SSE) architecture

Loaded when you work in `shared/services/`. The "client disconnect is not an error" rule applies to every route; the root `backend/src/CLAUDE.md` keeps a one-line copy.

## Server-Sent Events (SSE) Architecture

### Overview
The SSE system provides real-time, unidirectional communication from server to client, enabling instant UI updates when backend services detect changes (e.g., scheduler finds movies available on Plex).

### Why SSE over WebSockets?
- ✅ **Unidirectional** - Server → Client is all we need
- ✅ **Standard HTTP** - Works through proxies and firewalls
- ✅ **Auto-reconnect** - Built into EventSource API
- ✅ **Lighter weight** - Simpler than WebSockets
- ✅ **Better browser support** - Native EventSource in all modern browsers

### Architecture Components

#### Backend Components

**1. SSEManager Service** (`backend/src/shared/services/sseManager.ts`)
- Singleton pattern for centralized connection management
- Tracks all connected clients with metadata (clientId, userId, connectedAt)
- Methods:
  - `addClient(clientId, res, userId)` - Register new SSE connection
  - `removeClient(clientId)` - Clean up disconnected client
  - `broadcast(event, data)` - Send to all connected clients
  - `broadcastToUser(userId, event, data)` - Send to specific user
  - `sendHeartbeat()` - Keep connections alive
  - `getStats()` - Connection statistics for monitoring

**2. SSE Routes** (`backend/src/features/admin/routes/sse.ts`)
- `GET /api/sse/events` - Main SSE endpoint (authenticated)
  - JWT token passed via query parameter (EventSource can't send headers)
  - Returns `text/event-stream` content type
  - Sends initial `connected` event
  - Heartbeat every 30 seconds
- `GET /api/sse/stats` - Connection statistics (admin only)
- `POST /api/sse/test-broadcast` - Manual event trigger (admin only, for testing)

**3. Event Emission Points**
- **Availability Service** (`availabilityCheckService.ts`)
  - Emits `request:changed` when content is confirmed available on Plex
  - Payload includes: changeType, requestId, status change, title, timestamp
- **Future**: Can be extended to other services (user actions, system events)

#### Frontend Components

**1. useServerEvents / ServerEventsProvider** (`src/shared/contexts/ServerEventsContext.tsx`)
- Single shared EventSource connection for the whole app (prevents connection exhaustion)
- `useServerEvents()` hook exposes the shared connection's subscribe/status API
- Connects automatically when user authenticated
- Subscribe/unsubscribe pattern for event handlers
- Exponential backoff reconnection (1s → 2s → 4s → 8s → 16s → max 30s)
- Automatic cleanup on logout

**2. Component Integration**
All homepage sections listen for `request:changed` events:
- `PendingApprovals.tsx` - Refresh pending requests
- `UserRequests.tsx` - Refresh user's request list
- `FeaturedMovies.tsx` - Refresh trending movies
- `StreamingMovies.tsx` - Refresh in-theaters list
- `StreamingTVShows.tsx` - Refresh streaming TV shows
- `FeaturedTVShows.tsx` - Refresh trending TV shows

### Event Flow Diagram

```
┌─────────────────────────────────────────────────────────┐
│                 Scheduler Service                        │
│  - Runs every N minutes                                  │
│  - Checks Plex for newly available content               │
│  - Updates database: status = "available"                │
└──────────────────────┬──────────────────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────────────────┐
│            Availability Service                          │
│  updateRequestToAvailable()                              │
│    ↓                                                     │
│  sseManager.broadcast('request:changed', {...})          │
└──────────────────────┬──────────────────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────────────────┐
│                SSEManager (Singleton)                    │
│  - Iterates through all connected clients                │
│  - Sends event to each Response stream                   │
│  - Format: "event: request:changed\ndata: {...}\n\n"    │
└──────────────────────┬──────────────────────────────────┘
                       │
                       ▼ (text/event-stream over HTTP)
┌─────────────────────────────────────────────────────────┐
│           Browser EventSource (per tab)                  │
│  - Receives event                                        │
│  - Parses JSON data                                      │
│  - Triggers registered event listeners                   │
└──────────────────────┬──────────────────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────────────────┐
│         useServerEvents Hook Subscribers                 │
│  - 6 homepage components listening                       │
│  - Each calls their refresh function                     │
│  - UI updates with new data instantly                    │
└─────────────────────────────────────────────────────────┘
```

### Event Format

**Standard SSE Message Structure:**
```
event: request:changed
data: {"changeType":"update","requestId":"abc-123","previousStatus":"pending","newStatus":"available","title":"Movie Title","contentType":"movie","source":"Scheduler","timestamp":1234567890}

```

**Event Types:**
- `connected` - Initial connection confirmation
- `request:changed` - Request status update (most common)
- `heartbeat` - Keep-alive ping (every 30s)

### Connection Lifecycle

**1. Connection Establishment**
```typescript
// Frontend (useServerEvents hook)
const token = localStorage.getItem('authToken');
const eventSource = new EventSource(`/api/sse/events?token=${token}`);

// Backend (SSE route)
res.writeHead(200, {
  'Content-Type': 'text/event-stream',
  'Cache-Control': 'no-cache',
  'Connection': 'keep-alive'
});
sseManager.addClient(clientId, res, userId);
```

**2. Heartbeat Mechanism**
```typescript
// Backend - every 30 seconds
setInterval(() => {
  sseManager.sendHeartbeat(); // Sends to all clients
}, 30000);
```

**3. Event Broadcasting**
```typescript
// Backend - from any service
sseManager.broadcast('request:changed', {
  changeType: 'update',
  requestId: request.id,
  previousStatus: 'pending',
  newStatus: 'available',
  timestamp: Date.now()
});
```

**4. Disconnection & Cleanup**
```typescript
// Backend - on client disconnect
req.on('close', () => {
  sseManager.removeClient(clientId);
  logger.info('SSE connection closed');
});

// Frontend - on logout or unmount
useEffect(() => {
  return () => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
    }
  };
}, []);
```

### Nginx Configuration

**Critical Settings for SSE:**
```nginx
location ~ ^/plex/api/sse/events {
    proxy_pass http://backend:3001;
    proxy_http_version 1.1;

    # SSE-specific headers
    proxy_set_header Connection '';

    # CRITICAL: Disable buffering
    proxy_buffering off;
    proxy_cache off;

    # Long timeouts for persistent connections
    proxy_connect_timeout 1h;
    proxy_send_timeout 1h;
    proxy_read_timeout 1h;

    # Enable chunked transfer encoding
    chunked_transfer_encoding on;

    # Disable rate limiting
    limit_req off;
}
```

**Why These Settings Matter:**
- `proxy_buffering off` - Without this, nginx buffers SSE messages and breaks real-time delivery
- `proxy_cache off` - SSE streams must not be cached
- Long timeouts - Connections stay open for hours
- `Connection: ''` - Prevents nginx from adding Connection: close

### Monitoring & Debugging

**Check SSE Connection Statistics:**
```bash
# Admin only
curl -H "Authorization: Bearer $TOKEN" http://localhost:3001/api/sse/stats
```

**Response:**
```json
{
  "totalClients": 3,
  "authenticatedClients": 3,
  "anonymousClients": 0,
  "clients": [
    {
      "id": "uuid-1",
      "userId": 1,
      "connectedAt": "2025-10-13T12:00:00.000Z",
      "connectedForMs": 45000,
      "connectedForSeconds": 45
    }
  ]
}
```

**Browser DevTools Debugging:**
1. **Network Tab** - Look for `events?token=...` request
   - Type: `eventsource`
   - Status: `200` or `pending` (stays open)
2. **EventStream Sub-Tab** - Shows live events as they arrive
3. **Console Tab** - useServerEvents hook logs all activity

**Backend Logs:**
```
[SSE] New SSE connection request from user dave (ID: 1)
[SSE] Client connected: uuid-abc-123
[SSE] Broadcasting to 3 clients
[SSE] SSE connection closed for user dave (ID: 1)
```

### Testing SSE

**Manual Test Script:**
```bash
# 1. Authenticate
TOKEN=$(curl -s -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"user","password":"pass"}' | jq -r '.token')

# 2. Connect to SSE (will stream events)
curl -N -H "Accept: text/event-stream" \
  "http://localhost:3001/api/sse/events?token=$TOKEN"

# 3. In another terminal, trigger broadcast
curl -X POST http://localhost:3001/api/sse/test-broadcast \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"event":"request:changed","data":{"test":true}}'
```

### Error Handling

**Frontend Reconnection:**
```typescript
eventSource.onerror = (error) => {
  console.error('[SSE] Connection error');
  eventSource.close();

  // Exponential backoff: 1s → 2s → 4s → 8s → 16s → 30s max
  const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), 30000);
  setTimeout(() => connect(), delay);
};
```

**Backend Error Scenarios:**
- **Token expired** → 401 response, frontend re-authenticates
- **Token malformed** → 401 response, frontend clears localStorage
- **User not found** → 401 response, frontend redirects to login
- **Connection lost** → Frontend auto-reconnects with backoff

#### ⚠️ A client disconnect is not an error — never log one at ERROR

Every SSE connection eventually dies, and in production essentially all of them
die by ordinary disconnect: tab close, reload, navigation, phone locking, proxy
recycling. Node surfaces those as `Error: aborted` (`code: 'ECONNRESET'`) on
`req.on('error')`, or as a failed `res.write` inside `sseManager`.

`logger.error` forwards to Sentry (`utils/logger.ts` → `logToSentry`), so
blanket-logging them made **every tab close a Sentry exception with a stack
trace** — unbounded noise on the one connection type guaranteed to generate it,
burying the genuine SSE failures you need during an incident (see the
Cloudflare/HTTP-3 fragility notes below). Three fired in ten minutes from a
single user on 2026-08-10, each immediately followed by a normal reconnect.

**Route every long-lived-response error path through `logStreamError`**
(`shared/utils/clientDisconnect.ts`). It drops recognised disconnects to a
one-line DEBUG with no error object attached, and leaves everything else at
ERROR with the error attached. `isClientDisconnectError` matches on `code`
(`ECONNRESET`, `ECONNABORTED`, `EPIPE`, the `ERR_STREAM_*` family) and on an
**exact** message (`aborted`, `request aborted`, `socket hang up`) — exact,
because substring matching would silently swallow real failures whose message
merely mentions one of those words.

Two related invariants in this path:

1. **`close` and `error` both fire for a single disconnect** — and
   `sseManager.addClient` registers a third handler on `res.on('close')`. All
   three call `removeClient`, so its `if (client)` guard is load-bearing, not
   defensive clutter: without it one disconnect logs and cleans up three times.
   Regression test: `features/admin/routes/__tests__/sse.disconnect.test.ts`.
2. **An aborted connection is *destroyed*, never *ended*.** `res.writableEnded`
   stays `false` forever on exactly the path that matters, so every liveness
   check here is `writableEnded || destroyed`. A bare `writableEnded` guard on
   the route's heartbeat interval would leak the timer for any disconnect that
   somehow bypassed both cleanup handlers.

**Known inefficiency, deliberately not changed:** the per-connection heartbeat
interval in `sse.ts` calls `sseManager.sendHeartbeat()`, which broadcasts to
*all* clients. With N connections every client receives N heartbeats per 15s
window. Harmless at current scale, quadratic at any real one — fix by moving to
a single process-wide interval, not by making the route's timer smarter.

### Performance Considerations

**Scalability:**
- **Current**: In-memory Map of connections in SSEManager
- **Future**: For horizontal scaling, use Redis Pub/Sub for cross-server broadcasting
- **Memory**: Each connection ~1-2KB, 1000 connections = ~2MB

**Network:**
- Heartbeat overhead: ~50 bytes every 30s per connection
- Event overhead: ~200-500 bytes per event
- Negligible compared to polling (would be ~1KB+ every 30-60s per client)

**Load Testing:**
```bash
# Simulate 100 concurrent SSE connections
for i in {1..100}; do
  curl -N "http://localhost:3001/api/sse/events?token=$TOKEN" &
done

# Check stats
curl -H "Authorization: Bearer $TOKEN" \
  http://localhost:3001/api/sse/stats
```

### Security Considerations

**Authentication:**
- JWT token required for connection
- Token validated on every connection attempt
- User ID attached to connection for user-specific events

**Authorization:**
- `test-broadcast` endpoint: Admin only
- `stats` endpoint: Admin only
- Event filtering: Can filter events by user ID (not yet implemented)

**Rate Limiting:**
- SSE endpoint exempt from rate limiting (connections are long-lived)
- Test broadcast endpoint: Inherits general API rate limit

### Future Enhancements

**Planned:**
- User-specific event filtering (only send events for user's requests)
- Event replay for reconnection gaps (send missed events)
- Admin dashboard with live SSE connection metrics
- Rate limiting per user (connection quotas)
- Prometheus metrics for SSE health

**Possible:**
- Event channels (subscribe to specific event types only)
- Priority queuing for high-priority events
- Compression for event payloads
- Binary message support (currently JSON only)

### Cloudflare Configuration Requirements

**CRITICAL**: When deploying behind Cloudflare proxy, SSE requires specific configuration:

**Problem: QUIC protocol errors (`QUIC_PROTOCOL_ERROR`, `QUIC_TOO_MANY_RTOS`)**
- **Cause**: HTTP/3 (QUIC) is incompatible with long-lived SSE connections
- **Fix**: Disable HTTP/3 in Cloudflare dashboard (Speed → Optimization → Protocol Optimization)
- **Result**: Forces HTTP/2 (`h2`) which is stable for SSE
- **Reference**: See [deployment/README.md - Cloudflare Configuration](../../../../deployment/README.md#cloudflare-configuration-for-sse-server-sent-events)

**Required Cloudflare Settings:**
1. HTTP/3 (QUIC): **DISABLED**
2. Cache Rule: Bypass cache for `/plex/api/sse/events`
3. Read timeout: 600+ seconds

### Troubleshooting Guide

**Problem: No SSE connection in browser**
- Check: User logged in? Token in localStorage?
- Check: Backend running? Network tab shows 401?
- Fix: Logout and login again to refresh token

**Problem: Connection established but no events received**
- Check: EventStream tab in Network panel - shows events?
- Check: Backend logs - broadcasting to N clients?
- Fix: Trigger manual test broadcast to verify

**Problem: Connection drops frequently with QUIC errors**
- Check: HTTP/3 disabled in Cloudflare? (should use HTTP/2)
- Check: Cache bypass rule configured?
- Check: Network tab shows protocol `h2` not `h3`?
- Fix: See "Cloudflare Configuration Requirements" above

**Problem: Connection drops frequently (non-QUIC)**
- Check: Nginx buffering off? (`proxy_buffering off`)
- Check: Timeouts configured? (1h recommended)
- Fix: Update nginx config and restart

**Problem: Events delayed or batched**
- Cause: Nginx buffering enabled or Cloudflare caching
- Fix: Ensure `proxy_buffering off` in nginx config
- Fix: Verify cache bypass rule in Cloudflare
- Verify: Events should arrive within <1 second

**Problem: Memory leak in browser**
- Check: EventSource closed on logout/unmount?
- Check: Event listeners properly unsubscribed?
- Fix: Verify cleanup in useServerEvents hook

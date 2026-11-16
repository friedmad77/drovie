> **Setting it up?** Follow [docs/self-hosting/plex-webhook.md](../../docs/self-hosting/plex-webhook.md).
> This page is older developer background. Its setup steps are out of date: Plex's
> webhook form can't send headers, so the key goes in the URL as `?api_key=`.

# Plex Webhook Integration Guide

## Overview

Phase 3 of the Plex Sync optimization (PLX-116) adds real-time webhook support, enabling instant library updates instead of waiting for the next scheduled sync.

**Benefits:**
- **Instant updates**: Watch status and new content reflected in <5 seconds
- **Reduced polling**: Eliminate 90% of scheduled sync overhead
- **Better UX**: Request statuses update immediately when content is added/watched
- **Lower resource usage**: React to events instead of polling entire library

## Prerequisites

1. Plex Media Server with Plex Pass (webhooks require Plex Pass)
2. Webhook feature enabled in your Drovie settings
3. Webhook API key configured
4. Network access from Plex server to your application

## Setup Instructions

### Step 1: Enable Webhooks in Drovie

1. Navigate to **Admin Settings → Plex Configuration**
2. Scroll to **Webhook Settings** section
3. Set **Enable Webhooks** to `true`
4. Generate a secure API key (or use existing one)
5. (Optional) Configure IP whitelist for additional security
6. Save settings

### Step 2: Configure Plex Media Server

1. Open Plex Web App (http://your-plex-server:32400/web)
2. Navigate to **Settings** (wrench icon)
3. Go to **Account** section (may need Plex Pass)
4. Scroll to **Webhooks** section
5. Click **Add Webhook**

### Step 3: Enter Webhook URL

**Production URL:**
```
http://<production-server>:3001/api/webhooks/plex-event
```

**Development URL:**
```
http://localhost:3001/api/webhooks/plex-event
```

**Custom Header Required:**
```
X-Webhook-Key: your-webhook-api-key-here
```

⚠️ **Important**: Replace `your-webhook-api-key-here` with your actual webhook API key from Step 1.

### Step 4: Verify Setup

1. Play a movie or show in Plex and mark it as watched
2. Check application logs for webhook events:
   ```
   🪝 Plex Webhook: Received event "media.scrobble" for "Movie Title"
   ✅ Webhook: Updated movie 12345 watch status
   ```

3. Add new content to your Plex library
4. Verify it appears in the app within seconds

## Supported Events

### `media.scrobble`
**Trigger**: User finishes watching content (90% or more watched)

**Action**: Updates `view_count` and `last_viewed_at` in database

**Use case**: Instant watch status synchronization

### `library.new`
**Trigger**: New content added to Plex library

**Action**: Syncs the specific item to database (including metadata)

**Use case**: New movies/shows appear instantly without waiting for scheduled sync

### `library.on.deck`
**Trigger**: Content added to "Continue Watching" section

**Action**: Updates watch status

**Use case**: Resume watching updates

## Troubleshooting

### Webhooks Not Firing

**Check #1**: Verify Plex Pass subscription
```bash
# Plex webhooks require Plex Pass
# Verify in Plex Settings → Account
```

**Check #2**: Test webhook endpoint manually
```bash
curl -X POST http://localhost:3001/api/webhooks/plex-event \
  -H "X-Webhook-Key: your-api-key" \
  -H "Content-Type: multipart/form-data" \
  -F 'payload={"event":"library.new","Metadata":{"ratingKey":"12345","type":"movie","title":"Test Movie"}}'
```

**Check #3**: Review webhook logs
```bash
# In application logs, look for:
# ✅ "Webhook endpoint enabled"
# 🪝 "Plex Webhook: Received event..."
```

**Check #4**: Verify IP whitelist
```bash
# If using IP whitelist, ensure Plex server IP is allowed
# Check admin settings → webhook_ip_whitelist
```

### Authentication Failures

**Error**: `401 Missing API key` or `401 Invalid API key`

**Solution**:
1. Verify API key is set in application settings
2. Ensure `X-Webhook-Key` header is configured in Plex
3. API key must match exactly (case-sensitive)

### Rate Limiting

**Error**: `429 Too Many Requests`

**Cause**: Exceeded rate limit (default: 10 requests/minute/IP)

**Solution**:
1. Increase rate limit in settings: `webhook_rate_limit`
2. Check for duplicate webhook configurations in Plex
3. Review webhook logs for unusual activity

## Architecture

### Webhook Flow

```
Plex Event → Plex Server → HTTP POST → Your App
                                          ↓
                                    Authenticate
                                          ↓
                                    Parse Payload
                                          ↓
                                   Route to Handler
                                          ↓
                            ┌──────────────┴──────────────┐
                            ↓                             ↓
                    media.scrobble               library.new
                            ↓                             ↓
                  updateWatchStatus()           syncSingleItem()
                            ↓                             ↓
                    Update Database              Fetch from Plex
                            ↓                             ↓
                   Invalidate Cache             Update Database
```

### Database Updates

**Phase 1**: Timestamp filtering (filters 1600 → 50 items)
**Phase 2**: Database comparison (filters 50 → 35 items needing writes)
**Phase 3**: Instant updates (0-latency for specific items)

**Combined Effect**: Scheduled syncs handle bulk, webhooks handle real-time

## Performance Impact

### Before Phase 3 (Polling Only)
- Watch status updates: Every 15-60 minutes (sync interval)
- New content appears: Every 15-60 minutes
- Database queries: Full sync every interval

### After Phase 3 (Webhook + Polling)
- Watch status updates: <5 seconds (instant via webhook)
- New content appears: <5 seconds (instant via webhook)
- Database queries: Only for changed items
- Scheduled syncs: Reduced frequency possible (can increase to 6-12 hours)

**Resource Savings**: ~90% reduction in unnecessary sync operations

## Security Considerations

### API Key
- Stored as bcrypt hash in database
- Required in `X-Webhook-Key` header
- Generate strong keys: `openssl rand -base64 32`

### IP Whitelist
- Restrict webhook access to trusted IPs
- Configure in admin settings: `webhook_ip_whitelist`
- JSON array format: `["192.168.1.100", "10.0.0.1"]`

### Rate Limiting
- Prevents abuse and DoS attacks
- Configurable per IP address
- Default: 10 requests/minute

### Audit Logging
- All webhook calls logged to `webhook_logs` table
- Includes IP, headers, payload, response
- Review logs at: `/api/webhooks/logs` (admin only)

## Testing

### Manual Test

```bash
# Test media.scrobble event
curl -X POST http://localhost:3001/api/webhooks/plex-event \
  -H "X-Webhook-Key: your-api-key" \
  -H "Content-Type: multipart/form-data" \
  -F 'payload={"event":"media.scrobble","Metadata":{"ratingKey":"12345","viewCount":5,"title":"Test Movie"}}'

# Expected response:
# {"success":true,"message":"Plex event \"media.scrobble\" processed"}
```

### Real-World Test

1. Play a movie in Plex to 90%+ completion
2. Watch application logs for webhook event
3. Verify database `view_count` incremented
4. Check frontend shows updated watch status

## FAQ

**Q: Do I need webhooks if I already have scheduled syncs?**
A: No, but webhooks provide instant updates. Scheduled syncs remain as backup.

**Q: Can I disable scheduled syncs after enabling webhooks?**
A: Not recommended. Webhooks are for real-time updates; scheduled syncs catch missed events.

**Q: What happens if webhook fails?**
A: Scheduled sync will catch it on next run. No data loss.

**Q: Do webhooks work for all Plex events?**
A: Only `media.scrobble`, `library.new`, and `library.on.deck` are currently supported.

**Q: Can I use webhooks without Plex Pass?**
A: No, Plex webhooks require Plex Pass subscription.

## Related Documentation

- [Phase 1: Timestamp Filtering](../CLAUDE.md#plex-sync-service)
- [Phase 2: Database-Level Change Detection](../CLAUDE.md#plex-sync-service)
- [Webhook Settings API](../../src/features/webhooks/README.md)

## Support

For issues or questions:
1. Check application logs for webhook events
2. Review `webhook_logs` table for errors
3. Verify Plex Server has Plex Pass
4. Test webhook endpoint manually
5. Report issues with log excerpts

---

**Version**: Phase 3
**Last Updated**: 2025-10-09

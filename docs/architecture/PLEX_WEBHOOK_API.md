# Plex Check Webhook API Documentation

## Overview

The Plex Check Webhook provides a secure HTTP endpoint that external automation tools (like download managers, torrent clients, or custom scripts) can call to trigger immediate Plex availability checks. This allows you to automatically detect when requested content becomes available on your Plex server without waiting for the scheduled checker.

## Endpoint

```
POST /api/webhooks/plex-check
```

## Base URLs

- **Development**: `http://localhost:3001/api/webhooks/plex-check`
- **Production (Internal)**: `http://your-server.local:3001/api/webhooks/plex-check`
- **Production (External)**: `http://your-domain.com:3001/api/webhooks/plex-check`

## Authentication

The webhook requires API key authentication via HTTP header.

### Required Header

```
x-webhook-key: your-api-key-here
```

### Getting Your API Key

1. Log in to the Plex Request application as an admin
2. Navigate to **Settings** → **Plex Server**
3. Scroll to the **Webhook Configuration** section
4. Click **Generate New API Key**
5. **⚠️ IMPORTANT**: Copy the API key immediately - it will only be shown once!

## Security Features

### IP Whitelisting

Configure allowed IP addresses in Settings → Plex Server → Webhook Configuration.

- Leave empty (`[]`) to allow all IPs
- Add specific IPs: `["192.168.1.100", "10.0.0.50"]`
- Supports both IPv4 and IPv6

### Rate Limiting

- **Default**: 10 requests per minute per IP address
- Configurable in admin settings (`webhook_rate_limit`)
- Returns `429 Too Many Requests` when exceeded
- Rate limit headers included in all responses

### Enable/Disable

Toggle webhook functionality on/off in Settings → Plex Server without changing the API key or IP whitelist.

## Request Format

### Headers

| Header | Required | Description |
|--------|----------|-------------|
| `x-webhook-key` | Yes | Your webhook API key |
| `Content-Type` | No | `application/json` (if sending body) |

### Body Parameters

All body parameters are **optional**. If no body is provided, a full availability check is triggered.

| Parameter | Type | Description | Example |
|-----------|------|-------------|---------|
| `title` | string | Movie or show title | `"The Matrix"` |
| `tmdbId` | number | TMDB movie/show ID | `603` |
| `imdbId` | string | IMDB ID | `"tt0133093"` |
| `type` | string | Content type: `"movie"` or `"episode"` | `"movie"` |
| `year` | number | Release year (for movies) | `1999` |
| `season` | number | Season number (for episodes) | `1` |
| `episode` | number | Episode number (for episodes) | `5` |

### Request Examples

#### Full Check (No Body)

Triggers a comprehensive check of all pending/wanted requests:

```bash
curl -X POST \
  http://your-server.local:3001/api/webhooks/plex-check \
  -H "x-webhook-key: your-api-key-here"
```

#### Targeted Movie Check

Check for a specific movie by title:

```bash
curl -X POST \
  http://your-server.local:3001/api/webhooks/plex-check \
  -H "x-webhook-key: your-api-key-here" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "The Matrix",
    "year": 1999,
    "type": "movie"
  }'
```

#### Targeted Check by TMDB ID

```bash
curl -X POST \
  http://your-server.local:3001/api/webhooks/plex-check \
  -H "x-webhook-key: your-api-key-here" \
  -H "Content-Type: application/json" \
  -d '{
    "tmdbId": 603,
    "type": "movie"
  }'
```

#### TV Episode Check

```bash
curl -X POST \
  http://your-server.local:3001/api/webhooks/plex-check \
  -H "x-webhook-key: your-api-key-here" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Breaking Bad",
    "type": "episode",
    "season": 1,
    "episode": 1
  }'
```

## Response Format

### Success Response (200 OK)

```json
{
  "success": true,
  "message": "Plex availability check triggered",
  "timestamp": "2025-10-05T12:34:56.789Z",
  "processingTime": 123
}
```

### Rate Limit Headers

All responses include rate limit information:

```
X-RateLimit-Limit: 10
X-RateLimit-Remaining: 7
X-RateLimit-Reset: 2025-10-05T12:35:00.000Z
```

### Error Responses

#### 401 Unauthorized - Missing API Key

```json
{
  "error": "Missing API key"
}
```

#### 401 Unauthorized - Invalid API Key

```json
{
  "error": "Invalid API key"
}
```

#### 403 Forbidden - IP Not Allowed

```json
{
  "error": "IP address not allowed"
}
```

#### 429 Too Many Requests

```json
{
  "error": "Too many requests",
  "message": "Rate limit exceeded. Maximum 10 requests per minute.",
  "retryAfter": 45
}
```

Response headers:
```
Retry-After: 45
```

#### 503 Service Unavailable

```json
{
  "error": "Webhook service unavailable"
}
```

*Webhooks are disabled in settings.*

#### 500 Internal Server Error

```json
{
  "error": "Internal server error"
}
```

## Integration Examples

### Sonarr/Radarr Webhook

Configure in Settings → Connect → Webhook:

**URL**:
```
http://your-server.local:3001/api/webhooks/plex-check
```

**Method**: `POST`

**Headers**:
```json
{
  "x-webhook-key": "your-api-key-here"
}
```

**Body** (using Radarr variables):
```json
{
  "title": "{Movie Title}",
  "tmdbId": {Movie TmdbId},
  "year": {Movie Year},
  "type": "movie"
}
```

### qBittorrent Run External Program

Settings → Downloads → Run external program on torrent completion:

```bash
curl -X POST \
  -H "x-webhook-key: your-api-key-here" \
  http://your-server.local:3001/api/webhooks/plex-check
```

### Transmission Script

Create a script `~/.config/transmission/on-complete.sh`:

```bash
#!/bin/bash
curl -s -X POST \
  -H "x-webhook-key: your-api-key-here" \
  http://your-server.local:3001/api/webhooks/plex-check
```

Make it executable and configure in Transmission settings:
```bash
chmod +x ~/.config/transmission/on-complete.sh
```

### Custom Python Script

```python
import requests

WEBHOOK_URL = "http://your-server.local:3001/api/webhooks/plex-check"
API_KEY = "your-api-key-here"

def trigger_plex_check(title=None, tmdb_id=None):
    """Trigger a Plex availability check"""
    headers = {"x-webhook-key": API_KEY}

    payload = {}
    if title:
        payload["title"] = title
    if tmdb_id:
        payload["tmdbId"] = tmdb_id
        payload["type"] = "movie"

    response = requests.post(
        WEBHOOK_URL,
        headers=headers,
        json=payload if payload else None
    )

    return response.json()

# Examples
trigger_plex_check()  # Full check
trigger_plex_check(title="The Matrix", tmdb_id=603)  # Targeted check
```

### Node.js / JavaScript

```javascript
const axios = require('axios');

const WEBHOOK_URL = 'http://your-server.local:3001/api/webhooks/plex-check';
const API_KEY = 'your-api-key-here';

async function triggerPlexCheck(options = {}) {
  try {
    const response = await axios.post(WEBHOOK_URL, options, {
      headers: {
        'x-webhook-key': API_KEY,
        'Content-Type': 'application/json'
      }
    });

    console.log('Success:', response.data);
    return response.data;
  } catch (error) {
    if (error.response) {
      console.error('Error:', error.response.status, error.response.data);
    } else {
      console.error('Error:', error.message);
    }
    throw error;
  }
}

// Examples
await triggerPlexCheck();  // Full check
await triggerPlexCheck({ title: 'The Matrix', tmdbId: 603, type: 'movie' });
```

## Monitoring & Troubleshooting

### Viewing Webhook Logs

1. Log in as admin
2. Navigate to **Settings** → **Plex Server** → **Webhook Configuration**
3. Click **View Webhook Logs**

Logs include:
- Request timestamp
- Source IP address
- Request headers and body
- Response status and body
- Error messages (if any)

### Server Startup Log

When the backend starts, you'll see one of these messages:

```
🟢 Webhook endpoint enabled: POST /api/webhooks/plex-check
```

or

```
ℹ️ Webhook endpoint available but disabled (enable in settings)
```

### Testing Your Webhook

Quick test with verbose output:

```bash
curl -v -X POST \
  -H "x-webhook-key: your-api-key-here" \
  http://your-server.local:3001/api/webhooks/plex-check
```

### Common Issues

#### "Missing API key"
- Ensure you're sending the `x-webhook-key` header (case-sensitive)
- Check that you're using the correct header name (not `Authorization`)

#### "Invalid API key"
- Verify the API key hasn't been regenerated
- Copy the key exactly (no extra spaces or line breaks)

#### "IP address not allowed"
- Check the IP whitelist in webhook settings
- Your actual IP might be different if behind a proxy/NAT
- Set whitelist to `[]` to allow all IPs for testing

#### "Webhook service unavailable"
- Enable webhooks in Settings → Plex Server → Webhook Configuration
- Verify the backend server is running

#### "Too many requests"
- Wait for the rate limit window to reset (check `Retry-After` header)
- Increase `webhook_rate_limit` in settings if needed

## Best Practices

### Security

1. **Keep your API key secret** - treat it like a password
2. **Use IP whitelisting** in production environments
3. **Regenerate keys** if you suspect compromise
4. **Monitor webhook logs** for suspicious activity
5. **Use HTTPS** if exposing webhook publicly (configure reverse proxy)

### Performance

1. **Use targeted checks** when you know the specific content
2. **Avoid rapid-fire requests** - respect rate limits
3. **Handle errors gracefully** - implement retry logic with exponential backoff
4. **Don't trigger on every file** - batch updates when possible

### Reliability

1. **Test webhook configuration** before deploying automation
2. **Monitor webhook logs** for failures
3. **Implement timeouts** in your webhook calls (30-60 seconds recommended)
4. **Handle all error codes** appropriately in your integration

## Advanced Configuration

### Adjusting Rate Limits

Admins can modify the rate limit via database settings:

```sql
UPDATE settings
SET value = '20'
WHERE key = 'webhook_rate_limit';
```

Default: 10 requests per minute per IP

### IP Whitelist Format

The IP whitelist uses JSON array format:

```json
["192.168.1.100", "10.0.0.50", "2001:db8::1"]
```

- Empty array `[]` = allow all IPs
- Supports both IPv4 and IPv6
- No CIDR notation support (yet)

## API Versioning

Current API version: **v1** (implicit in URL)

This webhook API is considered **stable**. Any breaking changes will be:
1. Announced in release notes
2. Supported with both old and new formats during transition
3. Given at least 60 days deprecation notice

## Support

For issues, feature requests, or questions:
- Check webhook logs in the admin settings
- Review server logs for detailed error messages
- Consult the GitHub repository issues section

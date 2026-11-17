# Audit Log Schema Documentation

## Overview

This document defines the audit log schema and data structure for the Plex Request application, providing comprehensive tracking of user activities and system events for security, compliance, and operational monitoring.

## Database Schema

### audit_logs Table Structure

```sql
CREATE TABLE audit_logs (
    id SERIAL PRIMARY KEY,
    user_id INTEGER,
    username VARCHAR(255),
    event_type VARCHAR(50) NOT NULL,
    event_category VARCHAR(50) NOT NULL,
    event_description TEXT NOT NULL,
    event_metadata JSONB,
    ip_address INET,
    user_agent TEXT,
    session_id VARCHAR(255),
    timestamp TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    request_path VARCHAR(500),
    request_method VARCHAR(10),
    response_status INTEGER,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Indexes for performance
CREATE INDEX idx_audit_logs_user_id ON audit_logs(user_id);
CREATE INDEX idx_audit_logs_event_type ON audit_logs(event_type);
CREATE INDEX idx_audit_logs_event_category ON audit_logs(event_category);
CREATE INDEX idx_audit_logs_timestamp ON audit_logs(timestamp DESC);
CREATE INDEX idx_audit_logs_ip_address ON audit_logs(ip_address);
CREATE INDEX idx_audit_logs_metadata ON audit_logs USING GIN(event_metadata);
```

## Field Definitions

### Core Fields

| Field | Type | Description | Required |
|-------|------|-------------|----------|
| `id` | SERIAL | Unique identifier for audit log entry | Yes |
| `user_id` | INTEGER | Internal user ID (null for anonymous events) | No |
| `username` | VARCHAR(255) | Username for identification | No |
| `event_type` | VARCHAR(50) | Specific event type identifier | Yes |
| `event_category` | VARCHAR(50) | High-level event category | Yes |
| `event_description` | TEXT | Human-readable event description | Yes |
| `timestamp` | TIMESTAMPTZ | When the event occurred | Yes |

### Context Fields

| Field | Type | Description | Required |
|-------|------|-------------|----------|
| `event_metadata` | JSONB | Structured event-specific data | No |
| `ip_address` | INET | Client IP address | No |
| `user_agent` | TEXT | Client user agent string | No |
| `session_id` | VARCHAR(255) | Session identifier | No |
| `request_path` | VARCHAR(500) | API endpoint or page path | No |
| `request_method` | VARCHAR(10) | HTTP method (GET, POST, etc.) | No |
| `response_status` | INTEGER | HTTP response status code | No |

## Event Categories

### Authentication Events
- **Category**: `authentication`
- **Purpose**: Track login, logout, and session management
- **Retention**: 2 years for security analysis

#### Event Types
- `login_success` - Successful user login
- `login_failure` - Failed login attempt
- `logout` - User logout (manual or automatic)
- `token_refresh` - JWT token refresh
- `session_timeout` - Session expired due to inactivity

### Request Management Events
- **Category**: `request`
- **Purpose**: Track movie and TV show request activities
- **Retention**: 1 year for operational analysis

#### Event Types
- `request_created` - New movie/TV request submitted
- `request_updated` - Request status or details modified
- `request_deleted` - Request removed by user or admin
- `request_approved` - Admin approved request
- `request_rejected` - Admin rejected request

### Search Events
- **Category**: `search`
- **Purpose**: Track search behavior and content discovery
- **Retention**: 6 months for usage analytics

#### Event Types
- `movie_search` - Movie search performed
- `person_search` - Person/actor search performed
- `advanced_search` - Advanced search with filters
- `torrent_search` - Admin torrent search (when available)

### Movie View Events
- **Category**: `movie_view`
- **Purpose**: Track content viewing and interest patterns
- **Retention**: 6 months for usage analytics

#### Event Types
- `movie_details_viewed` - Movie details page accessed
- `tv_details_viewed` - TV show details page accessed
- `cast_member_clicked` - Cast member profile accessed
- `external_link_clicked` - External link (TMDB, IMDb) accessed

### List Browse Events
- **Category**: `list_browse`
- **Purpose**: Track browsing behavior and content discovery
- **Retention**: 6 months for usage analytics

#### Event Types
- `popular_movies_viewed` - Popular movies list accessed
- `top_rated_viewed` - Top rated movies list accessed
- `upcoming_viewed` - Upcoming movies list accessed
- `genre_filtered` - Genre filter applied to lists

### Settings Events
- **Category**: `settings`
- **Purpose**: Track configuration changes and preferences
- **Retention**: 1 year for audit compliance

#### Event Types
- `user_settings_updated` - User preferences modified
- `admin_settings_updated` - System settings modified (admin only)
- `notification_settings_changed` - Notification preferences updated
- `push_subscription_added` - Push notification subscription created
- `push_subscription_removed` - Push notification subscription deleted

### Notification Events
- **Category**: `notification`
- **Purpose**: Track notification delivery and user engagement
- **Retention**: 6 months for operational analysis

#### Event Types
- `push_notification_sent` - Push notification delivered
- `email_notification_sent` - Email notification sent
- `notification_clicked` - User clicked notification
- `notification_dismissed` - User dismissed notification

## Event Metadata Structure

### Authentication Metadata
```json
{
  "login_method": "username_password",
  "remember_me": true,
  "previous_login": "2024-01-15T10:30:00Z",
  "failed_attempts": 0,
  "security_warnings": []
}
```

### Request Metadata
```json
{
  "request_id": 123,
  "tmdb_id": 550,
  "title": "Fight Club",
  "year": 1999,
  "status": "pending",
  "request_type": "movie",
  "previous_status": "approved",
  "admin_notes": "Quality concerns addressed"
}
```

### Search Metadata
```json
{
  "query": "brad pitt",
  "search_type": "person",
  "filters": {
    "genre": ["Action", "Drama"],
    "year_range": "2020-2024",
    "rating_min": 7.0
  },
  "results_count": 25,
  "page": 1
}
```

### Movie View Metadata
```json
{
  "tmdb_id": 550,
  "title": "Fight Club",
  "year": 1999,
  "view_duration": 45000,
  "referrer": "search_results",
  "interactions": ["trailer_watched", "cast_viewed"],
  "request_initiated": true
}
```

### Settings Metadata
```json
{
  "setting_category": "notifications",
  "changes": {
    "email_enabled": {"old": false, "new": true},
    "push_enabled": {"old": true, "new": true}
  },
  "admin_user": "admin_username",
  "approval_required": false
}
```

## Audit Log Analysis

### Security Analysis Queries

#### Failed Login Monitoring
```sql
SELECT ip_address, COUNT(*) as attempts,
       MAX(timestamp) as last_attempt
FROM audit_logs
WHERE event_type = 'login_failure'
  AND timestamp > NOW() - INTERVAL '1 hour'
GROUP BY ip_address
HAVING COUNT(*) > 5
ORDER BY attempts DESC;
```

#### Suspicious Activity Detection
```sql
SELECT user_id, username, ip_address,
       COUNT(DISTINCT event_type) as event_types,
       COUNT(*) as total_events
FROM audit_logs
WHERE timestamp > NOW() - INTERVAL '15 minutes'
  AND event_category IN ('authentication', 'settings')
GROUP BY user_id, username, ip_address
HAVING COUNT(*) > 50
ORDER BY total_events DESC;
```

### Usage Analytics Queries

#### Popular Search Terms
```sql
SELECT event_metadata->>'query' as search_term,
       COUNT(*) as search_count
FROM audit_logs
WHERE event_type = 'movie_search'
  AND timestamp > NOW() - INTERVAL '30 days'
  AND event_metadata->>'query' IS NOT NULL
GROUP BY event_metadata->>'query'
ORDER BY search_count DESC
LIMIT 20;
```

#### User Activity Patterns
```sql
SELECT DATE_TRUNC('hour', timestamp) as hour,
       event_category,
       COUNT(*) as event_count
FROM audit_logs
WHERE timestamp > NOW() - INTERVAL '7 days'
GROUP BY DATE_TRUNC('hour', timestamp), event_category
ORDER BY hour, event_category;
```

## Data Retention and Cleanup

### Retention Policies
- **Security Events**: 2 years retention for compliance
- **User Activity**: 1 year retention for operational analysis
- **Search/Browse**: 6 months retention for usage analytics
- **System Events**: 3 months retention for debugging

### Automated Cleanup
```sql
-- Monthly cleanup job
DELETE FROM audit_logs
WHERE event_category = 'search'
  AND timestamp < NOW() - INTERVAL '6 months';

DELETE FROM audit_logs
WHERE event_category = 'movie_view'
  AND timestamp < NOW() - INTERVAL '6 months';

DELETE FROM audit_logs
WHERE event_category = 'list_browse'
  AND timestamp < NOW() - INTERVAL '6 months';
```

## Privacy and Compliance

### Data Protection Measures
- **IP Address Hashing**: Optional IP address anonymization
- **User Agent Sanitization**: Remove identifying information
- **Metadata Filtering**: Remove sensitive data from metadata
- **Access Controls**: Restrict audit log access to administrators

### GDPR Compliance
- **Right to Access**: Users can view their audit log entries
- **Right to Rectification**: Correction of inaccurate audit data
- **Right to Erasure**: Deletion of user audit logs on account deletion
- **Data Minimization**: Collect only necessary audit information

### Export Format (User Data Request)
```json
{
  "user_id": 123,
  "username": "john_doe",
  "audit_logs": [
    {
      "timestamp": "2024-01-15T10:30:00Z",
      "event_type": "login_success",
      "event_description": "User logged in successfully",
      "ip_address": "192.168.1.100",
      "metadata": {}
    }
  ],
  "export_date": "2024-01-20T15:45:00Z",
  "total_entries": 1
}
```

## Monitoring and Alerting

### Real-time Alerts
- **Security Incidents**: Multiple failed logins, suspicious activity
- **System Errors**: High error rates, service failures
- **Compliance Violations**: Unauthorized access attempts
- **Performance Issues**: Unusual activity patterns

### Monitoring Dashboards
- **Security Dashboard**: Authentication events, failed attempts, IP analysis
- **Usage Dashboard**: Search patterns, popular content, user engagement
- **Operational Dashboard**: Request volumes, admin activities, system health
- **Compliance Dashboard**: Data retention status, privacy compliance metrics

This audit log schema provides comprehensive tracking capabilities while maintaining privacy and compliance requirements.
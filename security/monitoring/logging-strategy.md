# Logging Strategy

## Overview

This document outlines the comprehensive logging strategy for the Plex Request application, covering security monitoring, operational insights, debugging capabilities, and compliance requirements.

## Logging Architecture

### Multi-Layer Logging Approach
- **Application Logs**: Business logic and user activity
- **Security Logs**: Authentication and authorization events
- **System Logs**: Infrastructure and operational events
- **Audit Logs**: Comprehensive user activity tracking for compliance

### Log Storage Strategy
- **Local Files**: Development and debugging logs
- **Database**: Structured audit logs for analysis
- **Centralized Logging**: Future integration with log aggregation systems
- **Retention Policies**: Automatic cleanup based on log type and age

## Log Categories and Levels

### Security Logging

#### Authentication Events
```typescript
// Login Success
logger.security('AUTH_SUCCESS', {
  userId: 123,
  username: 'john_doe',
  ipAddress: '192.168.1.100',
  userAgent: 'Mozilla/5.0...',
  timestamp: new Date().toISOString()
});

// Login Failure
logger.security('AUTH_FAILURE', {
  username: 'attempted_user',
  ipAddress: '192.168.1.100',
  reason: 'invalid_credentials',
  attemptCount: 3,
  timestamp: new Date().toISOString()
});
```

#### Authorization Events
```typescript
// Permission Denied
logger.security('ACCESS_DENIED', {
  userId: 123,
  username: 'john_doe',
  resource: '/api/admin/settings',
  requiredRole: 'admin',
  userRole: 'user',
  ipAddress: '192.168.1.100'
});

// Admin Action
logger.security('ADMIN_ACTION', {
  adminId: 456,
  adminUsername: 'admin_user',
  action: 'approve_request',
  targetResource: 'movie_request_789',
  ipAddress: '192.168.1.50'
});
```

### Application Logging

#### User Activities
```typescript
// Movie Request
logger.info('REQUEST_CREATED', {
  userId: 123,
  requestId: 789,
  movieTitle: 'Inception',
  tmdbId: 27205,
  timestamp: new Date().toISOString()
});

// Search Activity
logger.info('MOVIE_SEARCH', {
  userId: 123,
  query: 'christopher nolan',
  resultsCount: 15,
  searchDuration: 250,
  timestamp: new Date().toISOString()
});
```

#### System Events
```typescript
// Service Startup
logger.info('SERVICE_STARTED', {
  service: 'plex-request-backend',
  version: '2.1.0',
  environment: 'production',
  port: 3001
});

// External API Integration
logger.info('EXTERNAL_API_CALL', {
  service: 'tmdb',
  endpoint: '/search/movie',
  responseTime: 150,
  statusCode: 200,
  cached: false
});
```

### Error Logging

#### Application Errors
```typescript
// Database Error
logger.error('DATABASE_ERROR', {
  query: 'SELECT * FROM movie_requests WHERE...',
  error: error.message,
  stack: error.stack,
  userId: 123,
  timestamp: new Date().toISOString()
});

// External Service Error
logger.error('EXTERNAL_SERVICE_ERROR', {
  service: 'jackett',
  endpoint: '/api/v2.0/indexers/all/results',
  error: 'Connection timeout',
  retryCount: 3,
  userId: 456
});
```

#### Security Errors
```typescript
// Suspicious Activity
logger.security('SUSPICIOUS_ACTIVITY', {
  userId: 123,
  activity: 'rapid_requests',
  count: 50,
  timeWindow: '5 minutes',
  ipAddress: '192.168.1.100',
  blocked: true
});

// Token Manipulation
logger.security('TOKEN_VIOLATION', {
  userId: 123,
  violation: 'expired_token_reuse',
  tokenAge: '2 hours',
  ipAddress: '192.168.1.100',
  action: 'session_terminated'
});
```

## Log Formatting and Structure

### Standard Log Format
```json
{
  "timestamp": "2024-01-15T10:30:00.000Z",
  "level": "INFO",
  "category": "APPLICATION",
  "event_type": "REQUEST_CREATED",
  "message": "User created new movie request",
  "context": {
    "userId": 123,
    "username": "john_doe",
    "requestId": 789,
    "movieTitle": "Inception",
    "tmdbId": 27205
  },
  "metadata": {
    "ipAddress": "192.168.1.100",
    "userAgent": "Mozilla/5.0...",
    "sessionId": "sess_abc123",
    "requestPath": "/api/movie-requests",
    "responseTime": 250
  }
}
```

### Security Log Format
```json
{
  "timestamp": "2024-01-15T10:30:00.000Z",
  "level": "SECURITY",
  "category": "AUTHENTICATION",
  "event_type": "LOGIN_SUCCESS",
  "message": "User successfully authenticated",
  "security_context": {
    "userId": 123,
    "username": "john_doe",
    "authMethod": "jwt",
    "sessionDuration": "7 days"
  },
  "network_context": {
    "ipAddress": "192.168.1.100",
    "userAgent": "Mozilla/5.0...",
    "geolocation": "US-CA",
    "reverseProxy": false
  },
  "risk_indicators": {
    "newDevice": false,
    "unusualLocation": false,
    "offHours": false,
    "riskScore": 0.2
  }
}
```

## Log Levels and Severity

### Level Definitions
| Level | Severity | Use Case | Retention |
|-------|----------|----------|-----------|
| `TRACE` | Lowest | Detailed debugging information | 1 day |
| `DEBUG` | Low | Development debugging | 3 days |
| `INFO` | Normal | General application events | 30 days |
| `WARN` | Medium | Warning conditions | 90 days |
| `ERROR` | High | Error conditions requiring attention | 1 year |
| `FATAL` | Critical | System failure events | 2 years |
| `SECURITY` | Critical | Security-related events | 2 years |

### Environment-Specific Levels
- **Development**: TRACE and above
- **Staging**: DEBUG and above
- **Production**: INFO and above (ERROR and SECURITY prioritized)

## Security Monitoring

### Real-time Security Alerts

#### Brute Force Detection
```typescript
// Monitor failed login attempts
const failedAttempts = await getFailedLoginsByIP(ipAddress, '15 minutes');
if (failedAttempts >= 5) {
  logger.security('BRUTE_FORCE_DETECTED', {
    ipAddress,
    attemptCount: failedAttempts,
    timeWindow: '15 minutes',
    action: 'ip_blocked'
  });

  // Trigger alert notification
  await sendSecurityAlert('brute_force', { ipAddress, attemptCount: failedAttempts });
}
```

#### Privilege Escalation Detection
```typescript
// Monitor admin action patterns
const adminActions = await getRecentAdminActions(userId, '1 hour');
if (adminActions.length > 20) {
  logger.security('EXCESSIVE_ADMIN_ACTIVITY', {
    userId,
    username,
    actionCount: adminActions.length,
    timeWindow: '1 hour',
    actions: adminActions.map(a => a.type)
  });
}
```

### Security Metrics Collection
- **Authentication Failure Rate**: Failed logins per time period
- **Unusual Access Patterns**: Off-hours access, new locations
- **Permission Violations**: Unauthorized access attempts
- **Token Anomalies**: Expired token usage, token manipulation

## Performance and Operational Monitoring

### Application Performance Metrics
```typescript
// API Response Time Tracking
logger.performance('API_RESPONSE', {
  endpoint: '/api/movie-requests',
  method: 'GET',
  responseTime: 250,
  statusCode: 200,
  userId: 123,
  cached: false
});

// Database Query Performance
logger.performance('DB_QUERY', {
  query: 'movie_search',
  executionTime: 50,
  rowsAffected: 25,
  indexUsed: true,
  cached: false
});
```

### System Health Monitoring
```typescript
// Memory Usage
logger.system('MEMORY_USAGE', {
  heapUsed: process.memoryUsage().heapUsed,
  heapTotal: process.memoryUsage().heapTotal,
  external: process.memoryUsage().external,
  threshold: 0.8
});

// Database Connection Pool
logger.system('DB_POOL_STATUS', {
  totalConnections: pool.totalCount,
  idleConnections: pool.idleCount,
  activeConnections: pool.totalCount - pool.idleCount,
  waitingClients: pool.waitingCount
});
```

## Error Tracking and Analysis

### Error Classification
- **User Errors**: Client-side validation failures
- **System Errors**: Server-side application errors
- **Integration Errors**: External service failures
- **Security Errors**: Authentication and authorization failures

### Error Context Collection
```typescript
// Comprehensive Error Logging
logger.error('REQUEST_PROCESSING_ERROR', {
  error: {
    name: error.name,
    message: error.message,
    stack: error.stack,
    code: error.code
  },
  request: {
    method: req.method,
    url: req.url,
    headers: sanitizeHeaders(req.headers),
    body: sanitizeBody(req.body),
    params: req.params,
    query: req.query
  },
  user: {
    userId: req.user?.id,
    username: req.user?.username,
    ipAddress: getClientIP(req),
    userAgent: req.get('User-Agent')
  },
  system: {
    timestamp: new Date().toISOString(),
    nodeVersion: process.version,
    environment: process.env.NODE_ENV,
    uptime: process.uptime()
  }
});
```

## Log Aggregation and Analysis

### Log Processing Pipeline
1. **Collection**: Gather logs from all application components
2. **Parsing**: Structure unstructured log data
3. **Enrichment**: Add context and metadata
4. **Storage**: Store in appropriate log storage systems
5. **Analysis**: Generate insights and alerts
6. **Retention**: Manage log lifecycle and cleanup

### Query and Search Capabilities
```sql
-- Security incident investigation
SELECT timestamp, event_type, context, metadata
FROM application_logs
WHERE level = 'SECURITY'
  AND timestamp BETWEEN '2024-01-15 10:00:00' AND '2024-01-15 11:00:00'
  AND context->>'ipAddress' = '192.168.1.100'
ORDER BY timestamp;

-- Performance analysis
SELECT
  DATE_TRUNC('hour', timestamp) as hour,
  event_type,
  AVG((metadata->>'responseTime')::int) as avg_response_time,
  COUNT(*) as request_count
FROM application_logs
WHERE event_type = 'API_RESPONSE'
  AND timestamp > NOW() - INTERVAL '24 hours'
GROUP BY hour, event_type
ORDER BY hour;
```

## Compliance and Audit Requirements

### Audit Trail Requirements
- **Immutable Logs**: Prevent log tampering and deletion
- **Log Integrity**: Cryptographic checksums for log verification
- **Access Logging**: Track who accessed audit logs
- **Retention Compliance**: Meet regulatory retention requirements

### Privacy Considerations
```typescript
// PII Sanitization
function sanitizeLogData(data: any): any {
  const sanitized = { ...data };

  // Remove or hash sensitive fields
  if (sanitized.password) delete sanitized.password;
  if (sanitized.email) sanitized.email = hashEmail(sanitized.email);
  if (sanitized.creditCard) delete sanitized.creditCard;

  return sanitized;
}
```

### Regulatory Compliance
- **GDPR**: Right to be forgotten in log data
- **SOX**: Financial transaction audit trails
- **HIPAA**: Healthcare data access logging (if applicable)
- **PCI DSS**: Payment data security logging (if applicable)

## Alerting and Notification

### Alert Categories
- **Critical Security**: Immediate notification required
- **System Failures**: Service degradation or outage
- **Performance Issues**: Response time or error rate thresholds
- **Compliance Violations**: Audit or privacy policy violations

### Alert Configuration
```yaml
alerts:
  brute_force_attack:
    condition: "failed_logins > 10 in 5 minutes"
    severity: "critical"
    notification: ["email", "slack", "sms"]

  high_error_rate:
    condition: "error_rate > 5% in 10 minutes"
    severity: "warning"
    notification: ["email", "slack"]

  database_connection_failure:
    condition: "db_connection_errors > 0"
    severity: "critical"
    notification: ["email", "slack", "pagerduty"]
```

## Implementation Best Practices

### Development Guidelines
- **Structured Logging**: Use consistent JSON format
- **Correlation IDs**: Track requests across services
- **Context Preservation**: Include relevant context in all logs
- **Performance Consideration**: Avoid logging in hot paths

### Security Guidelines
- **Sensitive Data**: Never log passwords, tokens, or PII
- **Log Injection**: Sanitize user input in log messages
- **Access Control**: Restrict log access to authorized personnel
- **Encryption**: Encrypt logs in transit and at rest

### Operational Guidelines
- **Log Rotation**: Prevent disk space issues
- **Backup Strategy**: Regular backup of critical logs
- **Monitoring**: Monitor logging system health
- **Testing**: Regular testing of log collection and alerting

This comprehensive logging strategy ensures effective monitoring, security oversight, and operational visibility while maintaining compliance and privacy requirements.
#!/bin/bash

# SSE Connection Test Script
# Tests basic SSE connectivity and authentication

set -e

echo "========================================="
echo "SSE Connection Test Suite"
echo "========================================="
echo ""

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Configuration
BACKEND_URL="http://localhost:3001"
TEST_USER="admin"
TEST_PASS="admin123"

echo "Step 1: Authenticate and get JWT token..."
echo "-----------------------------------------"

AUTH_RESPONSE=$(curl -s -X POST "${BACKEND_URL}/api/auth/login" \
  -H "Content-Type: application/json" \
  -d "{\"username\":\"${TEST_USER}\",\"password\":\"${TEST_PASS}\"}")

TOKEN=$(echo $AUTH_RESPONSE | grep -o '"token":"[^"]*"' | sed 's/"token":"\([^"]*\)"/\1/')

if [ -z "$TOKEN" ]; then
  echo -e "${RED}✗ Failed to obtain auth token${NC}"
  echo "Response: $AUTH_RESPONSE"
  exit 1
fi

echo -e "${GREEN}✓ Successfully obtained auth token${NC}"
echo "Token (first 20 chars): ${TOKEN:0:20}..."
echo ""

echo "Step 2: Test SSE connection..."
echo "-----------------------------------------"

echo "Attempting to connect to SSE endpoint..."
echo "URL: ${BACKEND_URL}/api/sse/events?token=..."
echo ""
echo "Listening for SSE events (will timeout after 10 seconds)..."
echo "Expected events: 'connected', 'heartbeat', 'request:changed'"
echo ""

# Use timeout to limit connection duration
timeout 10 curl -N -H "Accept: text/event-stream" \
  "${BACKEND_URL}/api/sse/events?token=${TOKEN}" 2>&1 || true

echo ""
echo ""

echo "Step 3: Check SSE connection statistics..."
echo "-----------------------------------------"

STATS=$(curl -s -X GET "${BACKEND_URL}/api/sse/stats" \
  -H "Authorization: Bearer ${TOKEN}")

echo "SSE Stats:"
echo "$STATS" | python3 -m json.tool 2>/dev/null || echo "$STATS"
echo ""

echo "Step 4: Test manual broadcast (admin only)..."
echo "-----------------------------------------"

BROADCAST_RESPONSE=$(curl -s -X POST "${BACKEND_URL}/api/sse/test-broadcast" \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{"event":"request:changed","data":{"test":true,"message":"Manual test broadcast"}}')

echo "Broadcast response:"
echo "$BROADCAST_RESPONSE" | python3 -m json.tool 2>/dev/null || echo "$BROADCAST_RESPONSE"
echo ""

echo "========================================="
echo "Test Complete"
echo "========================================="
echo ""
echo "Next steps:"
echo "1. Check browser console for SSE connection logs"
echo "2. Open Network tab and look for 'events' request"
echo "3. Open http://localhost:3000/plex/ and login"
echo "4. Verify components are subscribing to SSE events"
echo ""

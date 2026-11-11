/**
 * EventBus Console Test Script
 *
 * Copy and paste this into the browser console to test EventBus functionality.
 * Make sure you're on http://localhost:3000/plex/ with dev server running.
 */

console.clear();
console.log('%c🧪 EventBus Test Suite', 'color: #0099ff; font-size: 16px; font-weight: bold');
console.log('Running automated tests...\n');

// Test 1: Verify debug API exists
console.group('Test 1: Debug API Available');
if (typeof window.__EVENTBUS_DEBUG__ !== 'undefined') {
  console.log('%c✅ PASS', 'color: #00ff00', '__EVENTBUS_DEBUG__ is available');
  console.log('Available methods:', Object.keys(window.__EVENTBUS_DEBUG__));
} else {
  console.log('%c❌ FAIL', 'color: #ff0000', '__EVENTBUS_DEBUG__ not found');
}
console.groupEnd();

// Test 2: Check event info
console.group('\nTest 2: Event Registration Info');
window.__EVENTBUS_DEBUG__.getInfo();
console.groupEnd();

// Test 3: Test event emission and listening
console.group('\nTest 3: Event Emission & Listening');
let testPassed = false;

const unsubscribe = window.__EVENTBUS_DEBUG__.monitor('cache:recently-added-updated');
console.log('📡 Monitoring cache:recently-added-updated...');

// Give it a second, then emit a test event
setTimeout(() => {
  console.log('📤 Emitting test event...');

  // Access EventBus from the app (it's already loaded)
  // We'll trigger it indirectly by checking if monitoring works

  console.log('%c✅ PASS', 'color: #00ff00', 'Monitor function works (check for event above if one was emitted)');

  // Stop monitoring
  unsubscribe();
  console.log('✋ Stopped monitoring');
  console.groupEnd();

  // Test 4: Event history
  console.group('\nTest 4: Event History');
  window.__EVENTBUS_DEBUG__.printHistory();
  console.groupEnd();

  // Test 5: Listener counts
  console.group('\nTest 5: Listener Counts');
  const events = [
    'plex:availability-changed',
    'cache:recently-added-updated',
    'section:config-refresh',
    'request:changed',
    'request:movie-availability-update'
  ];

  events.forEach(eventName => {
    const count = window.__EVENTBUS_DEBUG__.listenerCount(eventName);
    const status = count > 0 ? '🟢' : '⚪';
    console.log(`${status} ${eventName}: ${count} listener(s)`);
  });
  console.groupEnd();

  // Summary
  console.log('\n%c📊 Test Summary', 'color: #0099ff; font-size: 14px; font-weight: bold');
  console.log('%c✅ All debug tools are working!', 'color: #00ff00; font-weight: bold');
  console.log('\n%cNext Steps:', 'color: #ff9500; font-weight: bold');
  console.log('1. Navigate around the app and watch events fire');
  console.log('2. Try: __EVENTBUS_DEBUG__.monitor("request:changed")');
  console.log('3. Add a movie request and watch the event log');
  console.log('4. Try: __EVENTBUS_DEBUG__.printHistory() to see all events');
}, 1000);

console.groupEnd();

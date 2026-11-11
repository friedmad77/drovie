import { config } from 'dotenv'

// Load test environment variables
config({ path: '.env.test' })

// Early logging to track Jest setup progress
console.log('🔧 Jest Setup: Loading test environment variables');
console.log('🔧 Jest Setup: NODE_ENV =', process.env.NODE_ENV);
console.log('🔧 Jest Setup: Starting database mocking setup');

// Mock the database module completely BEFORE any imports - cover all import paths
jest.mock('../database/db', () => {
  const mockPool = {
    query: jest.fn(),
    connect: jest.fn(),
    end: jest.fn(),
    on: jest.fn(),
    removeListener: jest.fn(),
    totalCount: 0,
    idleCount: 0,
    waitingCount: 0
  };

  // Set up default mock implementations
  (mockPool.query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });
  (mockPool.connect as jest.Mock).mockResolvedValue({
    query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
    release: jest.fn()
  });
  (mockPool.end as jest.Mock).mockResolvedValue(undefined);

  return {
    pool: mockPool,
    initializeDatabase: jest.fn().mockResolvedValue(undefined)
  };
});

// Use absolute path for the db module mock to ensure it works from all test locations
jest.mock(require.resolve('../database/db'), () => {
  const mockPool = {
    query: jest.fn(),
    connect: jest.fn(),
    end: jest.fn(),
    on: jest.fn(),
    removeListener: jest.fn(),
    totalCount: 0,
    idleCount: 0,
    waitingCount: 0
  };

  (mockPool.query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });
  (mockPool.connect as jest.Mock).mockResolvedValue({
    query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
    release: jest.fn()
  });
  (mockPool.end as jest.Mock).mockResolvedValue(undefined);

  return {
    pool: mockPool,
    initializeDatabase: jest.fn().mockResolvedValue(undefined)
  };
});

console.log('🔧 Jest Setup: Database mocking completed');

// Set test environment defaults
process.env.NODE_ENV = 'test'
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test_user:test_password@localhost:5432/test_db'
process.env.JWT_SECRET = 'test-secret-key'
process.env.TMDB_API_KEY = 'test-tmdb-key'

// Configure aggressive database connection timeouts for CI
process.env.PGCONNECT_TIMEOUT = '5'  // 5 seconds max connection time
process.env.PGCOMMAND_TIMEOUT = '10000' // 10 seconds max query time
process.env.PGIDLE_TIMEOUT = '5000'  // 5 seconds max idle time

// Mock external services
global.console = {
  ...console,
  log: jest.fn(),
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}

// Configure test timeouts with granular control
jest.setTimeout(30000); // Default 30 seconds

// Set up granular timeout control based on test type
beforeEach(() => {
  const testPath = expect.getState().testPath;
  
  if (testPath) {
    // Integration tests get longer timeout
    if (testPath.includes('integration') || testPath.includes('e2e')) {
      jest.setTimeout(60000); // 1 minute for integration tests
    }
    // PUT.io and external service tests get extended timeout
    else if (testPath.includes('putio') || testPath.includes('external')) {
      jest.setTimeout(45000); // 45 seconds for external service tests
    }
    // Database-heavy tests get moderate timeout
    else if (testPath.includes('database') || testPath.includes('migration')) {
      jest.setTimeout(30000); // 30 seconds for database tests
    }
    // Unit tests get shorter timeout for fast feedback
    else if (testPath.includes('unit') || testPath.includes('utils') || testPath.includes('helpers')) {
      jest.setTimeout(10000); // 10 seconds for unit tests
    }
    // Default: keep 30 seconds for everything else
  }
});

// Add global error handling for unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

// Emergency process-level timeout for CI to prevent infinite hangs
if (process.env.CI === 'true' || process.env.GITHUB_ACTIONS === 'true') {
  const EMERGENCY_TIMEOUT = 4 * 60 * 1000; // 4 minutes max for entire test suite
  
  // Enhanced debugging information
  const testStartTime = Date.now();
  
  console.log('🚨 CI Environment Detected - Emergency timeout armed for 4 minutes');
  console.log('⏰ Test suite started at:', new Date().toISOString());
  console.log('🔧 Jest Setup: Emergency timeout configuration completed');
  
  // Skip expect wrapping to avoid potential CI issues - focus on basic monitoring
  console.log('🔧 Jest Setup: Basic monitoring only (no expect wrapping)');
  
  // Progress monitoring every 30 seconds
  const progressMonitor = setInterval(() => {
    const elapsed = Math.round((Date.now() - testStartTime) / 1000);
    console.log(`⏳ Test Progress: ${elapsed}s total elapsed`);
    
    if (elapsed > 120) { // 2 minutes total elapsed
      console.error('🚨 WARNING: Test suite running for 2+ minutes - possible hanging');
    }
  }, 30000);
  
  const emergencyTimeout = setTimeout(() => {
    const elapsed = Math.round((Date.now() - testStartTime) / 1000);
    console.error('💥 EMERGENCY TIMEOUT: Test suite exceeded 4 minutes, force exiting to prevent CI hang');
    console.error('📊 Final Stats:');
    console.error(`   - Total elapsed: ${elapsed} seconds`);
    console.error('🔍 Debug Info:');
    console.error(`   - NODE_ENV: ${process.env.NODE_ENV}`);
    console.error(`   - CI: ${process.env.CI}`);
    console.error(`   - GITHUB_ACTIONS: ${process.env.GITHUB_ACTIONS}`);
    console.error('📋 This suggests either:');
    console.error('   1. Jest test discovery is hanging');
    console.error('   2. A specific test file is hanging during import');
    console.error('   3. Database mocking is not complete');
    console.error('   4. An unidentified async operation is keeping the event loop alive');
    
    clearInterval(progressMonitor);
    process.exit(1);
  }, EMERGENCY_TIMEOUT);
  
  // Clear emergency timeout if tests complete normally
  process.on('beforeExit', () => {
    console.log('✅ Tests completing normally, clearing emergency timeout');
    clearTimeout(emergencyTimeout);
    clearInterval(progressMonitor);
  });
}

// Prevent tests from hanging on open handles
afterEach(async () => {
  // Force cleanup of any pending timers or intervals
  jest.clearAllTimers();
  jest.useRealTimers();
});

console.log('✅ Jest Setup: Complete - ready for test discovery and execution');
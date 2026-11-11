#!/usr/bin/env node

// Production migration runner that handles environment variables
// This script loads the migration config and injects runtime environment variables

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// Load base configuration
const baseConfig = JSON.parse(fs.readFileSync('migrate.config.json', 'utf8'));

// Override with environment variables if available
const config = {
  ...baseConfig,
  host: process.env.DB_HOST || baseConfig.host,
  port: parseInt(process.env.DB_PORT || baseConfig.port),
  database: process.env.DB_NAME || baseConfig.database,
  user: process.env.DB_USER || baseConfig.user,
  password: process.env.DB_PASSWORD
};

// Write temporary config with environment variables
const tempConfigPath = 'migrate.config.runtime.json';
fs.writeFileSync(tempConfigPath, JSON.stringify(config, null, 2));

console.log('🔧 Production migration configuration loaded');
console.log(`🔧 Database: ${config.host}:${config.port}/${config.database}`);
console.log(`🔧 User: ${config.user}`);
console.log(`🔧 Password length: ${config.password ? config.password.length : 0}`);

try {
  // Get command line arguments (up, down, etc.)
  const args = process.argv.slice(2);
  const command = args.length > 0 ? args.join(' ') : 'up';
  
  console.log(`🚀 Running migration: ${command}`);
  
  // Run migration with temporary config
  execSync(`node-pg-migrate -f ${tempConfigPath} ${command}`, {
    stdio: 'inherit',
    env: { ...process.env }
  });
  
  console.log('✅ Migration completed successfully');
} catch (error) {
  console.error('❌ Migration failed:', error.message);
  process.exit(1);
} finally {
  // Clean up temporary config file
  if (fs.existsSync(tempConfigPath)) {
    fs.unlinkSync(tempConfigPath);
  }
}
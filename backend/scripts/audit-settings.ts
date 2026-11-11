/**
 * Settings Audit Script
 * Queries the database to list all existing settings and their usage status
 */

import { Pool } from 'pg';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';

// Load environment variables - try .env.local first, then .env
const envLocalPath = path.join(__dirname, '../.env.local');
const envPath = path.join(__dirname, '../.env');

if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath });
  console.log('Loaded .env.local');
} else if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath });
  console.log('Loaded .env');
} else {
  console.log('No .env file found, using defaults');
}

// Create database connection pool directly
const pool = new Pool(
  process.env.DATABASE_URL ? {
    connectionString: process.env.DATABASE_URL,
  } : {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432'),
    database: process.env.DB_NAME || 'plex_requests',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
  }
);
import fs from 'fs';

interface Setting {
  key: string;
  value: string | null;
  description: string | null;
  category: string;
  is_sensitive: boolean;
  created_at: Date;
  updated_at: Date;
}

async function auditSettings() {
  try {
    console.log('🔍 Querying database for all settings...\n');

    // Get all settings
    const result = await pool.query<Setting>(`
      SELECT 
        key,
        value,
        description,
        category,
        is_sensitive,
        created_at,
        updated_at
      FROM settings
      ORDER BY category, key
    `);

    const settings = result.rows;
    console.log(`Found ${settings.length} settings in database\n`);

    // Group by category
    const byCategory: Record<string, Setting[]> = {};
    settings.forEach(setting => {
      if (!byCategory[setting.category]) {
        byCategory[setting.category] = [];
      }
      byCategory[setting.category].push(setting);
    });

    // Print summary
    console.log('📊 Settings by Category:\n');
    Object.keys(byCategory).sort().forEach(category => {
      console.log(`  ${category}: ${byCategory[category].length} settings`);
    });

    // Check for potential duplicates
    console.log('\n🔍 Checking for potential duplicates...\n');
    const keys = settings.map(s => s.key);
    const duplicates: Array<{ pattern: string; found: string[] }> = [];
    
    // Check for similar keys
    const patterns: Record<string, string[]> = {
      'plex_sync_interval': ['plex_sync_interval_hours', 'plex_sync_interval_minutes'],
      'enable_tv_shows': ['enable_tv_shows', 'feature_tv_shows_enabled'],
      'enable_torrent_search': ['enable_torrent_search', 'feature_torrent_search_enabled'],
      'enable_related_movies': ['enable_related_movies', 'feature_related_movies_enabled', 'show_related_movies'],
      'availability_check': ['availability_check_interval_minutes', 'availability_check_interval_hours', 'availability_checker_interval_minutes'],
    };

    Object.entries(patterns).forEach(([pattern, possibleKeys]) => {
      const found = possibleKeys.filter(key => keys.includes(key));
      if (found.length > 1) {
        duplicates.push({ pattern, found });
        console.log(`  ⚠️  ${pattern}: Found ${found.length} variations: ${found.join(', ')}`);
      }
    });

    // Check for naming inconsistencies
    console.log('\n📝 Checking naming patterns...\n');
    const namingPatterns = {
      'enable_*': keys.filter(k => k.startsWith('enable_')).length,
      'feature_*_enabled': keys.filter(k => k.startsWith('feature_') && k.endsWith('_enabled')).length,
      'show_*': keys.filter(k => k.startsWith('show_')).length,
      '*_enabled': keys.filter(k => k.endsWith('_enabled') && !k.startsWith('feature_')).length,
    };

    Object.entries(namingPatterns).forEach(([pattern, count]) => {
      if (count > 0) {
        console.log(`  ${pattern}: ${count} settings`);
      }
    });

    // Generate detailed report
    const report = {
      total: settings.length,
      byCategory: Object.keys(byCategory).map(cat => ({
        category: cat,
        count: byCategory[cat].length,
        settings: byCategory[cat].map(s => ({
          key: s.key,
          hasValue: !!s.value,
          isSensitive: s.is_sensitive,
          description: s.description
        }))
      })),
      duplicates: duplicates,
      namingPatterns: namingPatterns,
      allKeys: keys.sort()
    };

    // Write report to file
    const reportPath = path.join(__dirname, '../../SETTINGS_DATABASE_AUDIT.json');
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    console.log(`\n✅ Detailed report written to: ${reportPath}`);

    // Write CSV for easy review
    const csvPath = path.join(__dirname, '../../SETTINGS_DATABASE_AUDIT.csv');
    const csv = [
      'key,value,description,category,is_sensitive,created_at,updated_at',
      ...settings.map(s => 
        `"${s.key}","${(s.value || '').replace(/"/g, '""')}","${(s.description || '').replace(/"/g, '""')}","${s.category}",${s.is_sensitive},"${s.created_at}","${s.updated_at}"`
      )
    ].join('\n');
    fs.writeFileSync(csvPath, csv);
    console.log(`✅ CSV export written to: ${csvPath}`);

    await pool.end();
    console.log('\n✅ Audit complete!');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error:', error);
    process.exit(1);
  }
}

auditSettings();

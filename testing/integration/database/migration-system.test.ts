import fs from 'fs';
import path from 'path';

describe('Migration System', () => {
  const migrationScriptPath = path.join(__dirname, '../../../backend/run-unified-migrations.js');

  describe('Migration Script', () => {
    test('should exist and be readable', () => {
      expect(fs.existsSync(migrationScriptPath)).toBe(true);
      
      const stats = fs.statSync(migrationScriptPath);
      expect(stats.isFile()).toBe(true);
    });

    test('should contain required configuration functions', () => {
      const content = fs.readFileSync(migrationScriptPath, 'utf-8');
      
      expect(content).toContain('getDatabaseConfig');
      expect(content).toContain('runMigrations');
      expect(content).toContain('DATABASE_URL');
      expect(content).toContain('NODE_ENV');
    });

    test('should handle environment detection', () => {
      const content = fs.readFileSync(migrationScriptPath, 'utf-8');
      
      // Check for production environment detection
      expect(content).toContain('NODE_ENV === \'production\'');
      expect(content).toContain('DB_HOST');
      expect(content).toContain('DB_PASSWORD');
      
      // Check for development fallback
      expect(content).toContain('localhost');
      expect(content).toContain('plex_user');
      expect(content).toContain('plex_password');
    });

    test('should include database connection retry logic', () => {
      const content = fs.readFileSync(migrationScriptPath, 'utf-8');
      
      expect(content).toContain('maxAttempts');
      expect(content).toContain('connectionAttempts');
      expect(content).toContain('setTimeout');
    });

    test('should include migration table management', () => {
      const content = fs.readFileSync(migrationScriptPath, 'utf-8');
      
      expect(content).toContain('pgmigrations');
      expect(content).toContain('CREATE TABLE IF NOT EXISTS');
      expect(content).toContain('run_on TIMESTAMP');
    });

    test('should handle migration file discovery', () => {
      const content = fs.readFileSync(migrationScriptPath, 'utf-8');
      
      expect(content).toContain('migrations');
      expect(content).toContain('src/shared/database/db/migrations');
      expect(content).toContain('.sql');
      expect(content).toContain('template');
    });

    test('should include transaction safety', () => {
      const content = fs.readFileSync(migrationScriptPath, 'utf-8');
      
      expect(content).toContain('BEGIN');
      expect(content).toContain('COMMIT');
      expect(content).toContain('ROLLBACK');
    });

    test('should support command line interface', () => {
      const content = fs.readFileSync(migrationScriptPath, 'utf-8');
      
      expect(content).toContain('--help');
      expect(content).toContain('--status');
      expect(content).toContain('process.argv');
    });

    test('should handle UP migration extraction', () => {
      const content = fs.readFileSync(migrationScriptPath, 'utf-8');
      
      expect(content).toContain('DOWN migration');
      expect(content).toContain('Down migration');
      expect(content).toContain('down migration');
      expect(content).toContain('split');
    });
  });

  describe('Migration Directory Structure', () => {
    test('should have migrations directory in expected locations', () => {
      const productionPath = path.join(__dirname, '../../../backend/migrations');
      const developmentPath = path.join(__dirname, '../../../backend/src/shared/database/db/migrations');

      // At least one of these should exist
      const hasProductionDir = fs.existsSync(productionPath);
      const hasDevelopmentDir = fs.existsSync(developmentPath);

      expect(hasProductionDir || hasDevelopmentDir).toBe(true);
    });

    test('should contain template file in development directory', () => {
      const developmentPath = path.join(__dirname, '../../../backend/src/shared/database/db/migrations');
      
      if (fs.existsSync(developmentPath)) {
        const files = fs.readdirSync(developmentPath);
        const hasTemplate = files.some(file => file.startsWith('template'));
        
        expect(hasTemplate).toBe(true);
      }
    });

    test('should have migration files with proper naming convention', () => {
      const developmentPath = path.join(__dirname, '../../../backend/src/shared/database/db/migrations');
      
      if (fs.existsSync(developmentPath)) {
        const files = fs.readdirSync(developmentPath);
        const migrationFiles = files.filter(file => 
          file.endsWith('.sql') && 
          !file.startsWith('template') &&
          /^\d+_/.test(file)
        );
        
        // Migrations up to 203 live in the baseline (baseline.sql), so the
        // folder may hold none; whatever it holds must come after it.
        migrationFiles.forEach(file => {
          expect(parseInt(file.slice(0, 3), 10)).toBeGreaterThan(203);
        });
        
        // Check naming convention: numbers_description.sql
        migrationFiles.forEach(file => {
          expect(file).toMatch(/^\d+_.+\.sql$/);
        });
      }
    });
  });

  describe('Migration File Content', () => {
    test('should contain SQL migrations with proper structure', () => {
      const developmentPath = path.join(__dirname, '../../../backend/src/shared/database/db/migrations');
      
      if (fs.existsSync(developmentPath)) {
        const files = fs.readdirSync(developmentPath);
        const migrationFiles = files.filter(file => 
          file.endsWith('.sql') && 
          !file.startsWith('template')
        );
        
        // Check at least one migration file
        if (migrationFiles.length > 0) {
          const firstMigration = path.join(developmentPath, migrationFiles[0]);
          const content = fs.readFileSync(firstMigration, 'utf-8');
          
          // Should contain SQL statements or be a valid baseline migration marker
          const hasValidSql = /(create|alter|insert|update|select)/i.test(content);
          const isBaselineMigration = content.toLowerCase().includes('baseline migration marker');
          
          expect(hasValidSql || isBaselineMigration).toBe(true);
        }
      }
    });

    test('template file should provide guidance', () => {
      const developmentPath = path.join(__dirname, '../../../backend/src/shared/database/db/migrations');
      
      if (fs.existsSync(developmentPath)) {
        const files = fs.readdirSync(developmentPath);
        const templateFile = files.find(file => file.startsWith('template'));
        
        if (templateFile) {
          const templatePath = path.join(developmentPath, templateFile);
          const content = fs.readFileSync(templatePath, 'utf-8');
          
          expect(content).toContain('migration');
          expect(content.toLowerCase()).toMatch(/(create|alter|example)/);
        }
      }
    });
  });

  describe('Error Handling', () => {
    test('migration script should handle errors gracefully', () => {
      const content = fs.readFileSync(migrationScriptPath, 'utf-8');
      
      expect(content).toContain('catch');
      expect(content).toContain('error');
      expect(content).toContain('process.exit(1)');
      expect(content).toContain('console.error');
    });

    test('should include connection timeout handling', () => {
      const content = fs.readFileSync(migrationScriptPath, 'utf-8');
      
      expect(content).toContain('connectionTimeoutMillis');
      expect(content).toContain('idleTimeoutMillis');
    });

    test('should validate environment configuration', () => {
      const content = fs.readFileSync(migrationScriptPath, 'utf-8');
      
      // Should check for required environment variables
      expect(content).toContain('DB_HOST');
      expect(content).toContain('DB_PASSWORD');
      expect(content).toContain('DATABASE_URL');
    });
  });

  describe('Production Readiness', () => {
    test('should support production database configuration', () => {
      const content = fs.readFileSync(migrationScriptPath, 'utf-8');
      
      expect(content).toContain('plex-request-db');
      expect(content).toContain('plex_secure_user');
      expect(content).toContain('plex_requests');
    });

    test('should include logging for production monitoring', () => {
      const content = fs.readFileSync(migrationScriptPath, 'utf-8');
      
      expect(content).toContain('console.log');
      expect(content).toContain('Starting');
      expect(content).toContain('Database connection successful');
      expect(content).toContain('Successfully applied');
    });

    test('should handle migration status reporting', () => {
      const content = fs.readFileSync(migrationScriptPath, 'utf-8');
      
      expect(content).toContain('Migration Status');
      expect(content).toContain('applied');
      expect(content).toContain('pending');
    });
  });
});
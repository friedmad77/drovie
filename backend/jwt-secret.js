// Prints the JWT secret the app should use when JWT_SECRET is unset (PLX-214).
//
// Generates a random secret on first boot, stores it in app_secrets, and
// returns the stored one on every later boot, so sessions survive restarts and
// upgrades. Concurrent first boots converge on one value (ON CONFLICT DO
// NOTHING, then read back). Run by start.sh after migrations; prints only the
// secret on stdout.
const crypto = require('crypto');
const { Pool } = require('pg');

const pool = new Pool(process.env.DATABASE_URL ? {
  connectionString: process.env.DATABASE_URL,
  max: 1,
} : {
  host: process.env.DB_HOST || 'postgres-prod',
  port: parseInt(process.env.DB_PORT || '5432', 10),
  database: process.env.DB_NAME || 'plex_requests',
  user: process.env.DB_USER || 'plex_secure_user',
  password: process.env.DB_PASSWORD,
  max: 1,
});

(async () => {
  try {
    await pool.query(
      `INSERT INTO app_secrets (key, value) VALUES ('jwt_secret', $1)
       ON CONFLICT (key) DO NOTHING`,
      [crypto.randomBytes(48).toString('base64')],
    );
    const { rows } = await pool.query(`SELECT value FROM app_secrets WHERE key = 'jwt_secret'`);
    process.stdout.write(rows[0].value);
  } catch (err) {
    console.error('Could not load or create the stored JWT secret:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();

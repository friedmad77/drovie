// PLX-366: the downgrade guard and pre-migration backup helpers in the
// migration runner. The runner is plain JS so it can ship as-is in images.
const guard = require('../../run-unified-migrations.js');

describe('migration downgrade guard', () => {
  const known = ['001_initial', '203_rebrand', '224_inbox', '225_app_version_history'];

  test('numbers and newest migration', () => {
    expect(guard.migrationNumber('225_app_version_history')).toBe(225);
    expect(guard.migrationNumber('initial_schema')).toBeNull();
    expect(guard.newestMigration(known)).toBe('225_app_version_history');
    expect(guard.newestMigration(['legacy', '1000_x', '999_y'])).toBe('1000_x');
    expect(guard.newestMigration([])).toBeNull();
  });

  test('a database at or behind the image is not newer', () => {
    expect(guard.findNewerMigrations(new Set(known), known)).toEqual([]);
    expect(guard.findNewerMigrations(new Set(['001_initial', '224_inbox']), known)).toEqual([]);
  });

  test('legacy names the image no longer ships never count as newer', () => {
    const completed = new Set([...known, '045_renamed_long_ago', 'create_users_table']);
    expect(guard.findNewerMigrations(completed, known)).toEqual([]);
  });

  test('migrations numbered above the image are newer', () => {
    const completed = new Set([...known, '227_b', '226_a']);
    expect(guard.findNewerMigrations(completed, known)).toEqual(['226_a', '227_b']);
  });

  const history = [
    { app_version: '0.8.0', git_sha: null, newest_migration: '225_app_version_history', backup_file: null },
    { app_version: '0.9.0', git_sha: null, newest_migration: '226_a', backup_file: 'drovie-1-before-226_a.dump' },
    { app_version: '0.10.0', git_sha: null, newest_migration: '227_b', backup_file: 'drovie-2-before-227_b.dump' },
    // A later forced start of an older image must not be taken as "needed".
    { app_version: '0.8.0', git_sha: null, newest_migration: '227_b', backup_file: null },
  ];

  test('names the version needed and the backup from the first upgrade past the image', () => {
    const message = guard.buildDowngradeMessage({
      newer: ['226_a', '227_b'],
      knownNewest: '225_app_version_history',
      history,
      currentVersion: '0.8.0',
      currentSha: 'abcdef1234',
      backupDir: '/backups',
      fileExists: () => true,
    });
    expect(message).toContain('0.8.0 (abcdef1)');
    expect(message).toContain('0.10.0 or newer');
    expect(message).toContain('DROVIE_VERSION=0.10.0');
    expect(message).toContain('/backups/drovie-1-before-226_a.dump');
    expect(message).toContain('pg_restore -U drovie -d drovie --no-owner /backups/drovie-1-before-226_a.dump');
    expect(message).not.toContain('no longer on disk');
  });

  test('says so when the backup has been pruned, and copes with no history', () => {
    const pruned = guard.buildDowngradeMessage({
      newer: ['226_a'], knownNewest: '225_app_version_history', history,
      currentVersion: 'edge', backupDir: '/backups', fileExists: () => false,
    });
    expect(pruned).toContain('no longer on disk');
    expect(pruned).not.toContain('pg_restore');

    const bare = guard.buildDowngradeMessage({
      newer: ['226_a'], knownNewest: '225_app_version_history', history: [],
      currentVersion: 'edge', backupDir: '/backups', fileExists: () => true,
    });
    expect(bare).toContain('a newer version');
    expect(bare).toContain('restore a backup taken before the upgrade');
  });
});

describe('pre-migration backup', () => {
  const env = process.env;
  afterEach(() => { process.env = env; });

  test('file names sort by time and carry version and first migration', () => {
    const name = guard.backupFileName(new Date('2026-11-17T15:42:04.123Z'), 'sha-abc/1', '226_a');
    expect(name).toBe('drovie-20261117T154204Z-sha-abc-1-before-226_a.dump');
  });

  test('keeps only the newest N of its own files', () => {
    const files = [
      'drovie-20261103T000000Z-0.7.0-before-220_x.dump',
      'drovie-20261101T000000Z-0.6.0-before-210_x.dump',
      'drovie-20261105T000000Z-0.9.0-before-226_a.dump',
      'drovie-20261104T000000Z-0.8.0-before-225_a.dump',
      'my-own-backup.dump',
      '.partial-drovie-20261106T000000Z-1.0.0-before-230_a.dump',
    ];
    expect(guard.backupsToPrune(files, 3)).toEqual(['drovie-20261101T000000Z-0.6.0-before-210_x.dump']);
    expect(guard.backupsToPrune(files.slice(0, 2), 3)).toEqual([]);
  });

  test('settings: off without a directory, can be disabled, keep defaults to 3', () => {
    process.env = { ...env, DB_BACKUP_DIR: '', DB_BACKUP_BEFORE_MIGRATE: '', DB_BACKUP_KEEP: '' };
    expect(guard.backupSettings().enabled).toBe(false);
    process.env = { ...env, DB_BACKUP_DIR: '/backups', DB_BACKUP_KEEP: 'x' };
    expect(guard.backupSettings()).toEqual({ dir: '/backups', enabled: true, keep: 3 });
    process.env = { ...env, DB_BACKUP_DIR: '/backups', DB_BACKUP_BEFORE_MIGRATE: 'false', DB_BACKUP_KEEP: '5' };
    expect(guard.backupSettings()).toEqual({ dir: '/backups', enabled: false, keep: 5 });
  });
});

describe('downgrade message: builds of main', () => {
  test('suggests the exact sha tag for an edge (APP_VERSION "edge") build', () => {
    const message = guard.buildDowngradeMessage({
      newer: ['226_a'],
      knownNewest: '225_app_version_history',
      history: [{ app_version: 'edge', git_sha: '724c058aaaa', newest_migration: '226_a', backup_file: null }],
      currentVersion: '0.8.0',
      backupDir: '/backups',
      fileExists: () => true,
    });
    expect(message).toContain('edge (724c058) or newer');
    expect(message).toContain('DROVIE_VERSION=sha-724c058');
  });
});

describe('downgrade message: daily nightly builds (PLX-382)', () => {
  test('suggests the nightly-<short> tag for a nightly (APP_VERSION "nightly") build', () => {
    const message = guard.buildDowngradeMessage({
      newer: ['226_a'],
      knownNewest: '225_app_version_history',
      history: [{ app_version: 'nightly', git_sha: '9f1e2d3cccc', newest_migration: '226_a', backup_file: null }],
      currentVersion: '0.8.0',
      backupDir: '/backups',
      fileExists: () => true,
    });
    expect(message).toContain('nightly (9f1e2d3) or newer');
    expect(message).toContain('DROVIE_VERSION=nightly-9f1e2d3');
  });
});

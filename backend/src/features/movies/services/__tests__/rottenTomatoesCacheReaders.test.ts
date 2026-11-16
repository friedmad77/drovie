/// <reference types="jest" />

/**
 * The RT cache stores three shapes and only `rottenTomatoesService` knows how to
 * tell them apart (see the OMDb block in backend/src/features/movies/CLAUDE.md). The failure
 * marker is a *truthy object with no score fields*, so a module that reads the
 * cache directly and does `if (data) { ... data.critics_score }` gets something
 * that passes the truthiness check and then silently yields no rating.
 *
 * That is not hypothetical: `newsletterService` was exactly that reader. This
 * guard keeps the rule enforced rather than merely documented — the same reason
 * `omdbSingleClient.test.ts` exists.
 *
 * Reading `api_response_cache` for *other* cache types is fine; only the
 * `'rotten_tomatoes'` type is owned by the service.
 */

import { readFileSync } from 'fs';
import { join, relative } from 'path';
import { execFileSync } from 'child_process';

const BACKEND_SRC = join(__dirname, '..', '..', '..', '..');
const SERVICE = join(BACKEND_SRC, 'features', 'movies', 'services', 'rottenTomatoesService.ts');

function sourceFiles(): string[] {
  const out = execFileSync('git', ['ls-files', '*.ts'], { cwd: BACKEND_SRC, encoding: 'utf8' });
  return out.split('\n').filter(Boolean).map((p) => join(BACKEND_SRC, p));
}

describe('RT cache is read only through rottenTomatoesService', () => {
  it('has no direct cache reads for the rotten_tomatoes type', () => {
    // Matches a cache-service call whose cache-type argument is 'rotten_tomatoes',
    // e.g. getCachedResponseWithStatus('rotten_tomatoes', imdbId).
    const directRead = /getCachedResponse\w*\(\s*['"]rotten_tomatoes['"]/;

    const offenders = sourceFiles()
      .filter((file) => file !== SERVICE)
      .filter((file) => !file.includes('__tests__'))
      .filter((file) => directRead.test(readFileSync(file, 'utf8')))
      .map((file) => relative(BACKEND_SRC, file));

    expect(offenders).toEqual([]);
  });
});

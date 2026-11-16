/// <reference types="jest" />

/**
 * Enforces the OMDb single-client invariant documented in
 * backend/src/features/movies/CLAUDE.md:
 * `rottenTomatoesService` is the only module that may talk to OMDb.
 *
 * This exists because the invariant was asserted in prose and was false. Three
 * modules called OMDb directly, each with no cache, no request dedup and no
 * retry — so they burned the shared daily quota independently and returned
 * inconsistent numbers for the same film (one mapped Metacritic's `Metascore`
 * into an "audience score"). Two of them used **plaintext `http://`**, putting
 * the API key on the wire in the clear; the worst offender ran once per movie
 * across a whole-library scoring pass.
 *
 * A grep test rather than a lint rule because it is cheap, runs in the normal
 * suite, and states the reason in its failure message. Mirrors the existing
 * allowlist-style guard tests in this repo.
 */

import { readFileSync } from 'fs';
import { join, relative } from 'path';
import { execFileSync } from 'child_process';

const BACKEND_SRC = join(__dirname, '..', '..', '..', '..');
const SERVICE = join(BACKEND_SRC, 'features', 'movies', 'services', 'rottenTomatoesService.ts');

/** Every tracked .ts file under backend/src, via git so build output is excluded. */
function sourceFiles(): string[] {
  const out = execFileSync('git', ['ls-files', '*.ts'], { cwd: BACKEND_SRC, encoding: 'utf8' });
  return out.split('\n').filter(Boolean).map((p) => join(BACKEND_SRC, p));
}

describe('OMDb single-client invariant', () => {
  it('routes every OMDb call through rottenTomatoesService', () => {
    const offenders = sourceFiles()
      .filter((file) => file !== SERVICE)
      .filter((file) => !file.includes('__tests__'))
      // Matches the OMDb *host*, not the identifier — `configHelper.getOmdbApiKey`
      // merely resolves the key and is not a caller.
      .filter((file) => /omdbapi\.com/i.test(readFileSync(file, 'utf8')))
      .map((file) => relative(BACKEND_SRC, file));

    expect(offenders).toEqual([]);
  });

  it('never contacts OMDb over plaintext http', () => {
    const plaintext = sourceFiles()
      .filter((file) => !file.includes('__tests__'))
      .filter((file) => /http:\/\/(www\.)?omdbapi/i.test(readFileSync(file, 'utf8')))
      .map((file) => relative(BACKEND_SRC, file));

    expect(plaintext).toEqual([]);
  });

  it('pins the service itself to https', () => {
    expect(readFileSync(SERVICE, 'utf8')).toMatch(/const OMDB_BASE_URL = 'https:\/\/www\.omdbapi\.com'/);
  });
});

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { DOCS_FILTER, globToRegExp, isCodePath, isDocsOnly } from '../docs-only.mjs';

const repoRoot = path.resolve(__dirname, '../../../');
const workflow = (name: string) => parse(readFileSync(path.join(repoRoot, '.github/workflows', name), 'utf8'));

describe('globToRegExp', () => {
  it.each([
    ['**/*.md', 'README.md', true],
    ['**/*.md', 'backend/src/CLAUDE.md', true],
    ['**/*.md', 'src/foo.mdx', false],
    ['docs/**', 'docs/a/b.png', true],
    ['docs/**', 'src/docs/a.ts', false],
    ['*.md', 'docs/a.md', false],
    ['LICENSE', 'LICENSE', true],
    ['LICENSE', 'LICENSE.txt', false],
    ['.codex/**', 'xcodex/a', false],
  ])('%s vs %s → %s', (glob, file, expected) => {
    expect(globToRegExp(glob).test(file)).toBe(expected);
  });
});

describe('isCodePath', () => {
  it.each([
    'README.md',
    'CONTRIBUTING.md',
    'backend/src/CLAUDE.md',
    'docs/API.md',
    'docs/self-hosting/images/setup.png',
    '.codex/notes.txt',
    '.claude/settings.json',
    'LICENSE',
  ])('%s is docs', (file) => {
    expect(isCodePath(file)).toBe(false);
  });

  it.each([
    // Imported with ?raw into the web app's legal pages.
    'docs/legal/privacy.md',
    'docs/legal/terms.md',
    // The drovie.app site, also served by the production nginx.
    'public/app/index.html',
    'src/App.tsx',
    'backend/src/index.ts',
    '.github/workflows/ci.yml',
    'package-lock.json',
    'Dockerfile',
  ])('%s is code', (file) => {
    expect(isCodePath(file)).toBe(true);
  });
});

describe('isDocsOnly', () => {
  it('is true when every file is docs', () => {
    expect(isDocsOnly(['README.md', 'docs/API.md'])).toBe(true);
  });
  it('is false when any file is code', () => {
    expect(isDocsOnly(['README.md', 'src/App.tsx'])).toBe(false);
  });
  it('is false for an empty diff, so a run with nothing to compare still checks everything', () => {
    expect(isDocsOnly([])).toBe(false);
  });
});

// One definition of "docs": the push filters cannot import DOCS_FILTER, so pin them to it.
describe('workflow push filters match DOCS_FILTER', () => {
  it.each(['ci.yml', 'publish-image.yml'])('%s on.push.paths', (name) => {
    const push = workflow(name).on.push;
    expect(push['paths-ignore'], `${name} must not also set paths-ignore`).toBeUndefined();
    expect(push.paths).toEqual(DOCS_FILTER);
  });

  it('ci.yml pull_request has no path filter, so required checks always report', () => {
    const pr = workflow('ci.yml').on.pull_request;
    expect(pr.paths).toBeUndefined();
    expect(pr['paths-ignore']).toBeUndefined();
  });
});

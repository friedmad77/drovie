import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { DEPLOY_FILTER, DOCS_FILTER, globToRegExp, isCodePath, isDeployPath, isDocsOnly, isSiteOnly } from '../docs-only.mjs';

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
    // Rendered by the drovie.app site, so its tests must run.
    'docs/legal/privacy.md',
    'docs/legal/terms.md',
    'docs/legal/attributions.md',
    'public/app/index.html',
    'site/legal.mjs',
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

// PLX-335: the drovie.app site is deployed by Cloudflare Pages, not by this pipeline.
describe('isDeployPath', () => {
  it.each(['site/legal.mjs', 'site/_headers', 'public/app/index.html', 'docs/legal/privacy.md', 'docs/legal/terms.md', 'README.md'])(
    '%s needs no deploy',
    (file) => {
      expect(isDeployPath(file)).toBe(false);
    },
  );

  it.each(['docs/legal/attributions.md', 'public/sw.js', 'src/App.tsx', 'backend/src/index.ts', '.github/workflows/ci.yml'])(
    '%s needs a deploy',
    (file) => {
      expect(isDeployPath(file)).toBe(true);
    },
  );
});

describe('isSiteOnly', () => {
  it('is true when only site files (and maybe docs) change', () => {
    expect(isSiteOnly(['docs/legal/privacy.md'])).toBe(true);
    expect(isSiteOnly(['public/app/index.html', 'site/build.sh', 'README.md'])).toBe(true);
  });
  it('is false when anything needs a deploy', () => {
    expect(isSiteOnly(['docs/legal/privacy.md', 'src/App.tsx'])).toBe(false);
    expect(isSiteOnly(['docs/legal/attributions.md'])).toBe(false);
  });
  it('is false for a docs-only or empty change', () => {
    expect(isSiteOnly(['README.md'])).toBe(false);
    expect(isSiteOnly([])).toBe(false);
  });
});

// One definition of what deploys: the push filters cannot import DEPLOY_FILTER, so pin them to it.
describe('workflow push filters match DEPLOY_FILTER', () => {
  it('DEPLOY_FILTER extends DOCS_FILTER', () => {
    expect(DEPLOY_FILTER.slice(0, DOCS_FILTER.length)).toEqual(DOCS_FILTER);
  });

  it('ci.yml on.push.paths', () => {
    const push = workflow('ci.yml').on.push;
    expect(push['paths-ignore'], 'ci.yml must not also set paths-ignore').toBeUndefined();
    expect(push.paths).toEqual(DEPLOY_FILTER);
  });

  // publish-image.yml inherits that filter instead of repeating it: a nightly is published only when
  // ci.yml completes on main (PLX-373), and ci.yml never starts for a push the filter drops.
  it('publish-image.yml publishes nightlies from CI completing on main, not from a push', () => {
    const on = workflow('publish-image.yml').on;
    expect(on.workflow_run).toEqual({ workflows: [workflow('ci.yml').name], types: ['completed'], branches: ['main'] });
    expect(on.push.branches, 'a push to main must not publish before CI passes').toBeUndefined();
    expect(on.push.tags).toEqual(['v*.*.*']);
  });

  it('ci.yml skips the Docker build on site-only PRs', () => {
    expect(workflow('ci.yml').jobs['docker-build'].if).toContain("needs.prior-pass.outputs.site_only != 'true'");
  });

  it('ci.yml pull_request has no path filter, so required checks always report', () => {
    const pr = workflow('ci.yml').on.pull_request;
    expect(pr.paths).toBeUndefined();
    expect(pr['paths-ignore']).toBeUndefined();
  });
});

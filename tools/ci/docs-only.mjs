#!/usr/bin/env node
// Whether a pull request changes ONLY documentation, so ci.yml can skip its test and Docker jobs.
//
//   node tools/ci/docs-only.mjs   writes docs_only=true|false to GITHUB_OUTPUT
//
// ⚠️ ONE DEFINITION, TWO TRIGGERS. A docs-only push to main never starts ci.yml at all: its `push`
// trigger carries a `paths` filter. A pull_request cannot use that filter, because a workflow that
// never starts leaves any required status check waiting forever and the PR unmergeable. So PRs always
// start, and `prior-pass` runs this to decide; every gate job then skips, and a job skipped by its
// `if:` reports as passing to branch protection. Both triggers must agree on what "docs" means, so
// the rule is DOCS_FILTER below and ci.yml's push `paths` must be exactly that list —
// tools/ci/__tests__/docs-only.test.ts fails if they drift.
//
// ⚠️ NOT EVERY .md IS DOCS. docs/legal/*.md are rendered by the drovie.app site (site/legal.mjs), and
// attributions.md is also imported with `?raw` into the web app's credits page
// (src/features/legal/legalDocuments.ts), so an edit to one is a code change that must be tested.
//
// SITE-ONLY CHANGES (PLX-335). site/, public/app/ and the privacy policy and terms reach users only
// through drovie.app, which Cloudflare Pages builds by itself on every push to main; the production
// nginx just 301s /drovie/app/* there. So a change to nothing else is tested on its PR but needs no
// Docker build and no production deploy: DEPLOY_FILTER drops those paths from the push trigger, and
// on a PR `site_only=true` skips the Docker job while the tests still run.
//
// ⚠️ IT FAILS TOWARD RUNNING THE CHECKS. Not a pull_request, an empty or unreadable diff, any error:
// docs_only=false and every gate runs. It never fails the job.

import { execFileSync } from 'node:child_process';
import { appendFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * GitHub `paths` filter semantics: patterns are evaluated in order and the LAST one that matches a
 * file decides; a `!` pattern excludes. A file that ends up included is "code" — it triggers CI.
 * Keep this identical to the `on.push.paths` list in .github/workflows/ci.yml.
 */
export const DOCS_FILTER = [
  '**',
  '!**/*.md',
  '!docs/**',
  '!.codex/**',
  '!.claude/**',
  '!LICENSE',
  // Shipped inside the web app: see the header.
  'docs/legal/**',
];

/** Converts one GitHub filter glob (`*`, `**`) to an anchored RegExp. */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i += 1) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') {
        re += '(?:.*/)?'; // `**/` — zero or more directories
        i += 2;
      } else {
        re += '.*'; // `**` — anything, slashes included
        i += 1;
      }
    } else if (c === '*') {
      re += '[^/]*';
    } else {
      re += c.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${re}$`);
}

/**
 * What a push to main must deploy: DOCS_FILTER minus the drovie.app site, which Cloudflare Pages
 * deploys on its own. Keep identical to `on.push.paths` in ci.yml and publish-image.yml.
 */
export const DEPLOY_FILTER = [
  ...DOCS_FILTER,
  '!site/**',
  '!public/app/**',
  '!docs/legal/privacy.md',
  '!docs/legal/terms.md',
];

const compile = (filter) => filter.map((p) => ({ exclude: p.startsWith('!'), re: globToRegExp(p.replace(/^!/, '')) }));
const matches = (compiled, file) => {
  let included = false;
  for (const { exclude, re } of compiled) if (re.test(file)) included = !exclude;
  return included;
};
const DOCS_COMPILED = compile(DOCS_FILTER);
const DEPLOY_COMPILED = compile(DEPLOY_FILTER);

/** True when a change to `file` (repo-relative) must run CI. */
export function isCodePath(file) {
  return matches(DOCS_COMPILED, file);
}

/** True when a change to `file` must reach the production server or the published image. */
export function isDeployPath(file) {
  return matches(DEPLOY_COMPILED, file);
}

/** True only for a non-empty list in which no file is code. */
export function isDocsOnly(files) {
  return files.length > 0 && !files.some(isCodePath);
}

/** True for a non-empty list with some site code but nothing that needs a deploy. */
export function isSiteOnly(files) {
  return files.length > 0 && !files.some(isDeployPath) && files.some(isCodePath);
}

function output(name, value) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

function main() {
  if (process.env.GITHUB_EVENT_NAME !== 'pull_request') {
    output('docs_only', 'false');
    output('site_only', 'false');
    return;
  }
  // A pull_request run checks out refs/pull/N/merge (fetch-depth 2): its first parent is main as
  // it is now, so this is exactly what the merge would change — not the branch's own history.
  const files = execFileSync('git', ['diff', '--name-only', '-z', 'HEAD^1', 'HEAD'], { encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
  const docsOnly = isDocsOnly(files);
  const siteOnly = isSiteOnly(files);
  output('docs_only', String(docsOnly));
  output('site_only', String(siteOnly));
  if (siteOnly) {
    const line = `drovie.app site-only change (${files.length} file(s)): tests run, Docker build skipped, merging will not deploy production.`;
    console.log(line);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### 🌐 ${line}\n`);
  } else if (docsOnly) {
    const line = `Docs-only change (${files.length} file(s)): tests and Docker builds skipped.`;
    console.log(line);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### 📝 ${line}\n`);
  } else {
    const first = files.find(isCodePath);
    console.log(first ? `Code change (e.g. ${first}); running every gate.` : 'Empty diff; running every gate.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    main();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.log(`::warning::Could not classify the diff (${message.split('\n')[0]}); running every gate.`);
    output('docs_only', 'false');
    output('site_only', 'false');
  }
}

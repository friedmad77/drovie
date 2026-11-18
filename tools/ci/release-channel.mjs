#!/usr/bin/env node
// Which release channel a publish-image.yml run belongs to, the version baked into the image,
// and the tags the multi-arch manifest gets (PLX-365).
//
//   IMAGE=ghcr.io/owner/drovie node tools/ci/release-channel.mjs
//     reads RELEASE_REF, RELEASE_SHA and RELEASE_CHANNEL (falling back to GITHUB_REF and
//     GITHUB_SHA), writes channel, version and tags (newline-separated) to GITHUB_OUTPUT.
//     publish-image.yml sets all three from tools/ci/publish-gate.mjs, because under workflow_run
//     GITHUB_SHA is not the commit CI tested (PLX-373) and Actions does not let a step override
//     GITHUB_* variables. RELEASE_CHANNEL only matters for main: it says whether this run is the
//     per-merge edge build or the once-a-day nightly (PLX-382).
//
// | Git ref                        | channel | version         | tags                                      |
// |--------------------------------|---------|-----------------|-------------------------------------------|
// | tag vX.Y.Z                     | stable  | X.Y.Z           | X.Y.Z, X.Y, latest, stable, beta          |
// | tag vX.Y.Z-<pre> (beta.N, rc.N)| beta    | X.Y.Z-<pre>     | X.Y.Z-<pre>, beta                         |
// | main, once a day (nightly)     | nightly | nightly         | nightly, nightly-<short>                  |
// | main, every green merge (edge) | edge    | edge            | edge, sha-<short>                         |
// | anything else (PRs, branches)  | dev     | dev             | none: nothing is published                |
//
// A stable release also moves `beta`, so someone on the beta channel is never behind stable.
// `latest` stays an alias of `stable` because every install made before channels existed pulls it.
// Edge keeps reporting "edge" as its version (GET /api/version has said so since PLX-224) and keeps
// the sha-<short> tags, so the version history of a database that ran the old per-merge "nightly"
// still names tags that exist. The commit tells two edge (or two nightly) builds apart.
//
// ⚠️ It fails the job on a tag that is not vX.Y.Z[-prerelease]. Better no image than an image whose
// version a client can't parse.

import { appendFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const RELEASE_TAG = /^v(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

/**
 * @param {{ ref: string, sha: string, channel?: string }} input  channel: 'nightly' for the daily
 *   build of main; anything else builds main as edge.
 * @returns {{ channel: 'stable' | 'beta' | 'nightly' | 'edge' | 'dev', version: string, tags: string[] }}
 */
export function releaseChannel({ ref, sha, channel }) {
  if (ref.startsWith('refs/tags/')) {
    const tag = ref.slice('refs/tags/'.length);
    const m = RELEASE_TAG.exec(tag);
    if (!m) throw new Error(`Tag "${tag}" is not a release tag (vX.Y.Z or vX.Y.Z-beta.N)`);
    const [, major, minor, patch, pre] = m;
    const version = `${major}.${minor}.${patch}${pre ? `-${pre}` : ''}`;
    if (pre) return { channel: 'beta', version, tags: [version, 'beta'] };
    return { channel: 'stable', version, tags: [version, `${major}.${minor}`, 'latest', 'stable', 'beta'] };
  }
  if (ref === 'refs/heads/main') {
    if (!/^[0-9a-f]{7,40}$/.test(sha)) throw new Error(`Commit "${sha}" is not a git SHA`);
    const short = sha.slice(0, 7);
    if (channel === 'nightly') return { channel: 'nightly', version: 'nightly', tags: ['nightly', `nightly-${short}`] };
    return { channel: 'edge', version: 'edge', tags: ['edge', `sha-${short}`] };
  }
  return { channel: 'dev', version: 'dev', tags: [] };
}

function main() {
  const image = process.env.IMAGE;
  if (!image) throw new Error('IMAGE is not set');
  const result = releaseChannel({
    ref: process.env.RELEASE_REF || process.env.GITHUB_REF || '',
    sha: process.env.RELEASE_SHA || process.env.GITHUB_SHA || '',
    channel: process.env.RELEASE_CHANNEL || '',
  });
  const tags = result.tags.map((t) => `${image}:${t}`);
  console.log(`Channel ${result.channel}, version ${result.version}`);
  for (const t of tags) console.log(`  ${t}`);
  const out = process.env.GITHUB_OUTPUT;
  if (out) {
    appendFileSync(out, `channel=${result.channel}\nversion=${result.version}\n`);
    appendFileSync(out, `tags<<__TAGS__\n${tags.join('\n')}\n__TAGS__\n`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    main();
  } catch (err) {
    console.log(`::error::${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

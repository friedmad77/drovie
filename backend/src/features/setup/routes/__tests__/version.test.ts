/// <reference types="jest" />

/** GET /api/version: public, and gates client features on `features`. */

import express from 'express';
import request from 'supertest';
import versionRouter, { SERVER_FEATURES } from '../version';

const app = () => express().use('/api/version', versionRouter);

describe('GET /api/version', () => {
  const env = { ...process.env };
  afterEach(() => { process.env = { ...env }; });

  it('needs no sign-in and reports the build', async () => {
    process.env.APP_VERSION = '0.2.0';
    process.env.DROVIE_CHANNEL = 'stable';
    process.env.GIT_SHA = 'abc123';
    const res = await request(app()).get('/api/version');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      name: 'Drovie', version: '0.2.0', channel: 'stable', commit: 'abc123', apiVersion: 1, features: [...SERVER_FEATURES],
      latest: null, updateAvailable: false,
    });
  });

  it.each([
    ['nightly', 'nightly'],
    [' Beta ', 'beta'],
    ['edge', 'edge'],
    ['weekly', 'dev'],
    ['', 'dev'],
  ])('reports DROVIE_CHANNEL %p as %p', async (raw, channel) => {
    process.env.DROVIE_CHANNEL = raw;
    const res = await request(app()).get('/api/version');
    expect(res.body.channel).toBe(channel);
  });

  it('says "dev" when the build did not set a version', async () => {
    delete process.env.APP_VERSION;
    delete process.env.DROVIE_CHANNEL;
    delete process.env.GIT_SHA;
    const res = await request(app()).get('/api/version');
    expect(res.body).toMatchObject({ version: 'dev', channel: 'dev', commit: null });
  });

  it('lists the Arr features native clients gate on', () => {
    expect(SERVER_FEATURES).toEqual(expect.arrayContaining(['download-providers', 'radarr', 'sonarr', 'arr-progress']));
  });
});

import { computeStage } from '../transferStage';

describe('computeStage', () => {
  it('reports put.io download while put.io is downloading', () => {
    expect(computeStage('DOWNLOADING', null, false)).toBe('putio_download');
  });

  it('reports put.io finalize during COMPLETING', () => {
    expect(computeStage('COMPLETING', null, false)).toBe('putio_finalize');
  });

  it('reports library download once put.io is done and the processor has not started', () => {
    expect(computeStage('COMPLETED', null, false)).toBe('library_download');
  });

  it('treats SEEDING as put.io being done, exactly like COMPLETED', () => {
    // put.io does not always land on COMPLETED: a torrent it finishes moves to
    // SEEDING and stays there while it seeds. The file is in put.io's cloud
    // either way, so this is precisely when the processor's final mile begins.
    // Falling through to 'putio_download' here is what let the cards draw a
    // checkmark and a "Downloaded" badge for the whole final mile, and — via
    // the `stage !== 'putio_download'` emission gate — stopped any further SSE
    // from going out, freezing the card until Plex indexed the file.
    expect(computeStage('SEEDING', null, false)).toBe('library_download');
  });

  it('still lets a live processor phase and a landing win over SEEDING', () => {
    expect(computeStage('SEEDING', 'download', false)).toBe('library_download');
    expect(computeStage('SEEDING', 'copy', false)).toBe('library_copy');
    expect(computeStage('SEEDING', null, true)).toBe('plex_scan');
  });

  it('reports the processor phase when one is active', () => {
    expect(computeStage('COMPLETED', 'download', false)).toBe('library_download');
    expect(computeStage('COMPLETED', 'copy', false)).toBe('library_copy');
  });

  it('reports plex scan once landed', () => {
    expect(computeStage('COMPLETED', null, true)).toBe('plex_scan');
  });

  it('lets an active processor phase win over a landed flag (a re-download)', () => {
    expect(computeStage('COMPLETED', 'copy', true)).toBe('library_copy');
  });
});

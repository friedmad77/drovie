import { describe, it, expect } from 'vitest';
import { countQueue } from '../utils/queueCounts';

describe('countQueue', () => {
  it('counts only approvals and wanted requests that have a source', () => {
    const movies = [
      { status: 'pending' },
      { status: 'wanted', torrentAvailability: null },
      { status: 'wanted', torrentAvailability: { count: 0 } },
      { status: 'wanted', torrentAvailability: { count: 4 } },
      { status: 'acquiring' },
      { status: 'available' },
    ];
    const episodes = [
      { status: 'wanted', torrent_count: null },
      { status: 'wanted', torrent_count: 2 },
      { status: 'acquiring' },
    ];
    expect(countQueue(movies, episodes)).toEqual({ approvals: 1, readyToDownload: 2 });
  });
});

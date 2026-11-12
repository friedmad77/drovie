import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SettingsSection } from '../SettingsSection';

/**
 * SettingsSection used to swallow its `actions` prop ("reserved for future
 * use"). Every page passes its master on/off switch through `actions`
 * (Put.io, push, Jackett, email, the Plex Detection Scheduler, the torrent
 * availability checker), so those features could not be turned on from
 * Settings at all.
 */
describe('SettingsSection', () => {
  it('renders the actions slot so master switches are reachable', () => {
    render(
      <SettingsSection
        id="putio"
        title="Put.io"
        icon={null}
        description="Put.io integration for downloads"
        actions={<button type="button">Enable Put.io</button>}
      >
        <p>body</p>
      </SettingsSection>
    );

    expect(screen.getByRole('button', { name: 'Enable Put.io' })).toBeInTheDocument();
    expect(screen.getByText('Put.io integration for downloads')).toBeInTheDocument();
    expect(screen.getByText('body')).toBeInTheDocument();
  });

  it('renders no header row when there is neither a description nor actions', () => {
    render(
      <SettingsSection id="plain" title="Plain" icon={null}>
        <p>body</p>
      </SettingsSection>
    );

    expect(screen.queryByTestId('settings-section-header-plain')).toBeNull();
  });
});

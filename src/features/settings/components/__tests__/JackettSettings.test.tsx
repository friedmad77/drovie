import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { JackettSettings } from '../JackettSettings';
import type { Setting } from '../../../../shared/types/settings';

const setting = (key: string, value: string) => ({ key, value, category: 'torrent_config' } as unknown as Setting);

describe('JackettSettings', () => {
  it('turns torrent search off when the enabled switch is clicked', async () => {
    const onSettingChange = vi.fn();
    render(
      <JackettSettings
        settings={[setting('enable_torrent_search', 'true'), setting('jackett_url', '')]}
        onSettingChange={onSettingChange}
        jackettStatus={null}
      />
    );

    const toggle = screen.getByRole('switch', { name: 'Enable torrent search' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    await userEvent.click(toggle);

    expect(onSettingChange).toHaveBeenCalledWith('enable_torrent_search', 'false');
  });
});

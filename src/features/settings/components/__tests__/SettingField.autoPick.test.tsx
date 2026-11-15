import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingField } from '../SettingField';
import type { Setting } from '../../../../shared/types/settings';

const setting = (key: string, value: string) => ({ key, value, category: 'torrents' } as unknown as Setting);

describe('auto-pick settings', () => {
  it('offers Off, auto-approved users, and everyone', async () => {
    const onChange = vi.fn();
    render(<SettingField setting={setting('torrent_auto_pick_movies', 'off')} value="off" onChange={onChange} />);

    const select = screen.getByRole('combobox');
    expect(screen.getByText('Auto-pick movie releases')).toBeInTheDocument();
    expect(Array.from((select as HTMLSelectElement).options).map(o => o.value)).toEqual(['off', 'auto_approved', 'everyone']);

    await userEvent.selectOptions(select, 'auto_approved');
    expect(onChange).toHaveBeenCalledWith('auto_approved');
  });
});

describe('Screeners setting', () => {
  it('offers allow, allow but never auto-pick, and skip', () => {
    render(<SettingField setting={setting('torrent_screeners', 'allow')} value="allow" onChange={vi.fn()} />);
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    expect(Array.from(select.options).map(o => o.value)).toEqual(['allow', 'no_auto_pick', 'skip']);
  });
});

describe('auto-pick hourly cap', () => {
  it('is a number box, not a switch', () => {
    render(<SettingField setting={setting('torrent_auto_pick_max_per_hour', '10')} value="10" onChange={vi.fn()} />);
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.getByDisplayValue('10')).toBeInTheDocument();
  });
});

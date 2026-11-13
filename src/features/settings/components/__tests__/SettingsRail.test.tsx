import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SettingsRail } from '../SettingsRail';
import { categories } from '../../config/categories';

const reminders = vi.hoisted(() => ({ current: ['email'] as string[] }));
vi.mock('../../../../shared/hooks/useSetupReminders', () => ({
  useSetupReminders: () => ({ reminders: reminders.current, dismiss: vi.fn() }),
}));

describe('SettingsRail', () => {
  it('lists every page under its group, linked to its URL', () => {
    render(<MemoryRouter><SettingsRail /></MemoryRouter>);
    for (const category of categories) {
      expect(screen.getByText(category.name)).toBeInTheDocument();
      for (const section of category.sections) {
        const link = screen.getAllByRole('link').find(a => a.getAttribute('href') === `/settings/${category.id}/${section.id}`);
        expect(link, `${category.id}/${section.id}`).toBeDefined();
      }
    }
  });

  it('marks the current page, or Overview when there is none', () => {
    const { rerender } = render(<MemoryRouter><SettingsRail /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');

    rerender(<MemoryRouter><SettingsRail activeCategory="system" activeSection="background_jobs" /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Background jobs' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Overview' })).not.toHaveAttribute('aria-current');
  });

  it('flags the page that finishes a skipped setup step', () => {
    reminders.current = ['email'];
    render(<MemoryRouter><SettingsRail /></MemoryRouter>);
    const email = screen.getAllByRole('link').find(a => a.getAttribute('href') === '/settings/notifications/email');
    const indexer = screen.getAllByRole('link').find(a => a.getAttribute('href') === '/settings/downloads/indexer');
    expect(email?.querySelector('[aria-label="Needs setup"]')).not.toBeNull();
    expect(indexer?.querySelector('[aria-label="Needs setup"]')).toBeNull();
  });

  it('flags the Jackett page while Jackett needs setup', () => {
    reminders.current = ['jackett'];
    render(<MemoryRouter><SettingsRail /></MemoryRouter>);
    const indexer = screen.getAllByRole('link').find(a => a.getAttribute('href') === '/settings/downloads/indexer');
    const email = screen.getAllByRole('link').find(a => a.getAttribute('href') === '/settings/notifications/email');
    expect(indexer?.querySelector('[aria-label="Needs setup"]')).not.toBeNull();
    expect(email?.querySelector('[aria-label="Needs setup"]')).toBeNull();
  });
});

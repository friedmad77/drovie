import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { LegalLinks } from '../components/LegalLinks';
import { LegalMarkdown } from '../components/LegalMarkdown';
import { parseBlocks } from '../parseLegalMarkdown';
import { LegalPage } from '../pages/LegalPage';
import { isLegalPath } from '../legalDocuments';

const renderAt = (path: string, ui: React.ReactElement) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={ui} />
      </Routes>
    </MemoryRouter>,
  );

describe('parseBlocks', () => {
  it('splits headings, paragraphs, lists and callouts', () => {
    const blocks = parseBlocks('# Title\n\n> Draft\n> still draft\n\nOne\nTwo\n\n- a\n  more a\n- b\n## Next');
    expect(blocks).toEqual([
      { kind: 'heading', level: 1, text: 'Title' },
      { kind: 'callout', lines: ['Draft', 'still draft'] },
      { kind: 'paragraph', lines: ['One', 'Two'] },
      { kind: 'list', items: ['a more a', 'b'] },
      { kind: 'heading', level: 2, text: 'Next' },
    ]);
  });
});

describe('LegalMarkdown', () => {
  it('renders inline formatting and keeps bracketed placeholders as text', () => {
    renderAt(
      '/legal/terms',
      <LegalMarkdown source={'See our [Privacy Policy](privacy), **this**, `code` and [TMDB](https://www.themoviedb.org/). Date: [not yet]'} />,
    );
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/legal/privacy');
    const external = screen.getByRole('link', { name: 'TMDB' });
    expect(external).toHaveAttribute('target', '_blank');
    expect(external).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText('this').tagName).toBe('STRONG');
    expect(screen.getByText('code').tagName).toBe('CODE');
    expect(screen.getByText(/Date: \[not yet\]/)).toBeInTheDocument();
  });

  it('never turns a non-web scheme into a link', () => {
    renderAt('/legal/terms', <LegalMarkdown source={'[click](javascript:void0)'} />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('click')).toBeInTheDocument();
  });

  it('renders raw HTML in the source as text, not markup', () => {
    const { container } = renderAt('/legal/terms', <LegalMarkdown source={'<img src=x onerror=alert(1)>'} />);
    expect(container.querySelector('img')).toBeNull();
  });
});

const legalSource = (slug: string) =>
  readFileSync(path.resolve(__dirname, '../../../../docs/legal', `${slug}.md`), 'utf8');

describe('LegalPage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders the credits in the app', () => {
    renderAt('/legal/attributions', <LegalPage />);
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Credits' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', 'https://drovie.app/privacy');
    expect(document.title).toBe('Credits and Attributions · Drovie');
  });

  // PLX-335: the privacy policy and terms are published only on drovie.app.
  it.each([
    ['privacy', 'https://drovie.app/privacy'],
    ['terms', 'https://drovie.app/terms'],
  ])('redirects /legal/%s to drovie.app', (slug, href) => {
    const replace = vi.fn();
    vi.stubGlobal('location', { ...window.location, replace });
    renderAt(`/legal/${slug}`, <LegalPage />);
    expect(replace).toHaveBeenCalledWith(href);
    expect(screen.getByRole('link', { name: 'drovie.app' })).toHaveAttribute('href', href);
  });

  it('names Lowcontrast LLC in the privacy policy and terms', () => {
    for (const slug of ['privacy', 'terms']) {
      expect(legalSource(slug)).toContain('Lowcontrast LLC');
    }
  });

  it('sends an unknown legal path to the credits', () => {
    renderAt('/legal/nope', <LegalPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Credits and Attributions' })).toBeInTheDocument();
  });
});

describe('LegalLinks', () => {
  it('links Privacy and Terms to drovie.app in a new tab and Credits in the app', () => {
    renderAt('/', <LegalLinks />);
    for (const [name, href] of [
      ['Privacy', 'https://drovie.app/privacy'],
      ['Terms', 'https://drovie.app/terms'],
    ]) {
      const link = screen.getByRole('link', { name });
      expect(link).toHaveAttribute('href', href);
      expect(link).toHaveAttribute('target', '_blank');
    }
    expect(screen.getByRole('link', { name: 'Credits' })).toHaveAttribute('href', '/legal/attributions');
  });
});

describe('isLegalPath', () => {
  it('matches only /legal and below', () => {
    expect(isLegalPath('/legal')).toBe(true);
    expect(isLegalPath('/legal/privacy')).toBe(true);
    expect(isLegalPath('/legalese')).toBe(false);
    expect(isLegalPath('/settings/legal')).toBe(false);
  });
});

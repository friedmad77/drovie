import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { LegalMarkdown } from '../components/LegalMarkdown';
import { parseBlocks } from '../parseLegalMarkdown';
import { LegalPage } from '../pages/LegalPage';
import { LEGAL_DOCUMENTS, isLegalPath } from '../legalDocuments';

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

describe('LegalPage', () => {
  it.each(LEGAL_DOCUMENTS.map((d) => [d.slug, d.title]))('renders /legal/%s', (slug, title) => {
    renderAt(`/legal/${slug}`, <LegalPage />);
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: LEGAL_DOCUMENTS.find((d) => d.slug === slug)!.label })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(document.title).toBe(`${title} · Drovie`);
  });

  it('names Lowcontrast LLC in the privacy policy and terms', () => {
    for (const slug of ['privacy', 'terms']) {
      expect(LEGAL_DOCUMENTS.find((d) => d.slug === slug)!.source).toContain('Lowcontrast LLC');
    }
  });

  it('sends an unknown legal path to the privacy policy', () => {
    renderAt('/legal/nope', <LegalPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeInTheDocument();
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

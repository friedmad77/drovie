import React from 'react';
import { Link } from 'react-router-dom';
import { parseBlocks } from '../parseLegalMarkdown';

/**
 * Renders the legal documents in docs/legal/ (PLX-246).
 *
 * Those files are the single source of the text: GitHub renders them in the repository,
 * and the web app renders them here at /legal/*. This is deliberately a tiny subset of
 * Markdown, just what those documents use, so the app needs no Markdown dependency and
 * never sets raw HTML: headings (#, ##, ###), paragraphs (a single newline is a line
 * break), "- " lists, "> " callouts, **bold**, `code` and [links](url).
 *
 * A relative link such as `[Privacy Policy](privacy)` names another legal page and
 * becomes an in-app link to /legal/privacy; anything with a scheme opens in a new tab.
 */

const INLINE = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

function renderInline(text: string, keyPrefix = 'i'): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0;
    if (index > last) out.push(text.slice(last, index));
    const key = `${keyPrefix}-${n++}`;
    const [, bold, code, label, href] = match;
    if (bold !== undefined) {
      out.push(<strong key={key} className="font-semibold text-white">{renderInline(bold, key)}</strong>);
    } else if (code !== undefined) {
      out.push(<code key={key} className="rounded bg-white/10 px-1 py-0.5 text-[0.9em]">{code}</code>);
    } else if (SCHEME.test(href)) {
      // Only web and mail links are followed; anything else renders as plain text.
      out.push(
        /^(https?|mailto):/i.test(href) ? (
          <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="text-plex-orange underline hover:text-plex-orange/80">
            {label}
          </a>
        ) : (
          label
        ),
      );
    } else {
      out.push(
        <Link key={key} to={`/legal/${href.replace(/^\.?\/?/, '').replace(/\.md$/, '')}`} className="text-plex-orange underline hover:text-plex-orange/80">
          {label}
        </Link>,
      );
    }
    last = index + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function withBreaks(lines: string[], keyPrefix: string): React.ReactNode[] {
  return lines.flatMap((line, i) => [
    ...(i > 0 ? [<br key={`${keyPrefix}-br-${i}`} />] : []),
    ...renderInline(line, `${keyPrefix}-${i}`),
  ]);
}

export const LegalMarkdown: React.FC<{ source: string }> = ({ source }) => (
  <div className="space-y-4 text-[15px] leading-relaxed text-gray-300">
    {parseBlocks(source).map((block, i) => {
      const key = `b${i}`;
      switch (block.kind) {
        case 'heading':
          if (block.level === 1) {
            return <h1 key={key} className="text-3xl font-bold text-white">{renderInline(block.text, key)}</h1>;
          }
          if (block.level === 2) {
            return <h2 key={key} className="pt-4 text-xl font-semibold text-white">{renderInline(block.text, key)}</h2>;
          }
          return <h3 key={key} className="pt-2 text-lg font-semibold text-white">{renderInline(block.text, key)}</h3>;
        case 'list':
          return (
            <ul key={key} className="list-disc space-y-2 pl-6">
              {block.items.map((item, j) => <li key={`${key}-${j}`}>{renderInline(item, `${key}-${j}`)}</li>)}
            </ul>
          );
        case 'callout':
          return (
            <div key={key} role="note" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-amber-100">
              {withBreaks(block.lines, key)}
            </div>
          );
        default:
          return <p key={key}>{withBreaks(block.lines, key)}</p>;
      }
    })}
  </div>
);

LegalMarkdown.displayName = 'LegalMarkdown';

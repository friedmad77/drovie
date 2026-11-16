// The legal text lives in docs/legal/. The privacy policy and terms are published only on
// drovie.app (site/legal.mjs builds them), so editing them never needs a server deploy and
// every Drovie server links to the one canonical copy (PLX-335). Credits stays in the app:
// licence notices ship with the software. Vite inlines it at build time; .dockerignore
// re-includes docs/legal/*.md for the image builds, which otherwise skip every *.md.
import attributions from '../../../docs/legal/attributions.md?raw';

export { isLegalPath } from './legalPaths';

interface LegalDocumentBase {
  slug: string;
  /** Short label for links and tabs. */
  label: string;
  /** Browser tab title. */
  title: string;
}

/** Rendered by this app at /legal/<slug>. */
export interface InAppLegalDocument extends LegalDocumentBase {
  source: string;
  href?: undefined;
}

/** Published on drovie.app; /legal/<slug> redirects there. */
export interface ExternalLegalDocument extends LegalDocumentBase {
  href: string;
  source?: undefined;
}

export type LegalDocument = InAppLegalDocument | ExternalLegalDocument;

export const LEGAL_DOCUMENTS: readonly LegalDocument[] = [
  { slug: 'privacy', label: 'Privacy', title: 'Privacy Policy', href: 'https://drovie.app/privacy' },
  { slug: 'terms', label: 'Terms', title: 'Terms of Use', href: 'https://drovie.app/terms' },
  { slug: 'attributions', label: 'Credits', title: 'Credits and Attributions', source: attributions },
];

export const findLegalDocument = (slug: string | undefined): LegalDocument | undefined =>
  LEGAL_DOCUMENTS.find((doc) => doc.slug === slug);

// The legal text lives in docs/legal/ so GitHub (and the drovie repo) render the same
// words the app does. Vite inlines each file at build time; .dockerignore re-includes
// docs/legal/*.md for the image builds, which otherwise skip every *.md (PLX-246).
import privacy from '../../../docs/legal/privacy.md?raw';
import terms from '../../../docs/legal/terms.md?raw';
import attributions from '../../../docs/legal/attributions.md?raw';

export { isLegalPath } from './legalPaths';

export interface LegalDocument {
  slug: string;
  /** Short label for links and tabs. */
  label: string;
  /** Browser tab title. */
  title: string;
  source: string;
}

export const LEGAL_DOCUMENTS: readonly LegalDocument[] = [
  { slug: 'privacy', label: 'Privacy', title: 'Privacy Policy', source: privacy },
  { slug: 'terms', label: 'Terms', title: 'Terms of Use', source: terms },
  { slug: 'attributions', label: 'Credits', title: 'Credits and Attributions', source: attributions },
];

export const findLegalDocument = (slug: string | undefined): LegalDocument | undefined =>
  LEGAL_DOCUMENTS.find((doc) => doc.slug === slug);

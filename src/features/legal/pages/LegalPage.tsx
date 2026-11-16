import React, { useEffect } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { appUrl } from '../../../shared/utils/basePath';
import { LegalMarkdown } from '../components/LegalMarkdown';
import { LEGAL_DOCUMENTS, findLegalDocument } from '../legalDocuments';

/**
 * /legal/attributions, rendered outside the app shell and before the sign-in gate so
 * anyone can read it (PLX-246). The privacy policy and terms live on drovie.app, and
 * /legal/privacy and /legal/terms redirect there so old links keep working (PLX-335).
 */
export const LegalPage: React.FC = () => {
  const { pathname } = useLocation();
  const slug = pathname.replace(/^\/legal\/?/, '').replace(/\/$/, '');
  const doc = findLegalDocument(slug);
  const redirectTo = doc?.href;

  useEffect(() => {
    if (redirectTo) window.location.replace(redirectTo);
  }, [redirectTo]);

  useEffect(() => {
    if (!doc || doc.href) return;
    const previous = document.title;
    document.title = `${doc.title} · Drovie`;
    window.scrollTo(0, 0);
    return () => {
      document.title = previous;
    };
  }, [doc]);

  if (!doc) return <Navigate to="/legal/attributions" replace />;
  if (doc.href !== undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-plex-black px-4 font-plex text-sm text-gray-400">
        <p>
          Opening the {doc.title} on{' '}
          <a href={doc.href} className="text-plex-orange underline">
            drovie.app
          </a>
          …
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-plex-black font-plex text-gray-300">
      <header className="border-b border-white/10">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-4 px-4 py-5 sm:px-6">
          <Link to="/" aria-label="Back to Drovie">
            <img src={appUrl('static/images/logos/drovie-wordmark.svg')} alt="Drovie" className="h-7 w-auto" />
          </Link>
          <nav aria-label="Legal documents" className="flex gap-1 text-sm">
            {LEGAL_DOCUMENTS.map((d) =>
              d.href ? (
                <a key={d.slug} href={d.href} className="rounded-md px-3 py-1.5 text-gray-400 transition-colors hover:text-white">
                  {d.label}
                </a>
              ) : (
                <Link
                  key={d.slug}
                  to={`/legal/${d.slug}`}
                  aria-current={d.slug === doc.slug ? 'page' : undefined}
                  className={`rounded-md px-3 py-1.5 transition-colors ${
                    d.slug === doc.slug ? 'bg-white/10 text-white' : 'text-gray-400 hover:text-white'
                  }`}
                >
                  {d.label}
                </Link>
              ),
            )}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <LegalMarkdown source={doc.source} />
      </main>
      <footer className="mx-auto max-w-3xl border-t border-white/10 px-4 py-6 text-xs text-gray-500 sm:px-6">
        © Lowcontrast LLC · The Drovie server and web app are open-source software under the AGPL-3.0.
      </footer>
    </div>
  );
};

LegalPage.displayName = 'LegalPage';

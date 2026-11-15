import React from 'react';
import { Link } from 'react-router-dom';
import { LEGAL_DOCUMENTS } from '../legalDocuments';

interface LegalLinksProps {
  className?: string;
  onNavigate?: () => void;
}

/** "Privacy · Terms · Credits": the footer links on the login page and in the user menu. */
export const LegalLinks: React.FC<LegalLinksProps> = ({ className = '', onNavigate }) => (
  <nav aria-label="Legal" className={`flex flex-wrap items-center justify-center gap-x-2 text-xs text-gray-400 ${className}`}>
    {LEGAL_DOCUMENTS.map((doc, i) => (
      <React.Fragment key={doc.slug}>
        {i > 0 && <span aria-hidden>·</span>}
        <Link to={`/legal/${doc.slug}`} onClick={onNavigate} className="hover:text-white hover:underline">
          {doc.label}
        </Link>
      </React.Fragment>
    ))}
  </nav>
);

LegalLinks.displayName = 'LegalLinks';

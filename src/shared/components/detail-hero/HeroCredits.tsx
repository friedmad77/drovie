import React from 'react';

export interface HeroPerson {
  id?: number;
  name: string;
}

interface HeroCreditsProps {
  /** e.g. "Director" or "Creator". */
  leadLabel?: string;
  leads?: HeroPerson[];
  /** The first few billed cast members. */
  cast?: HeroPerson[];
  onPersonClick?: (personId: number, personName: string) => void;
  onPersonSearch?: (personName: string) => void;
}

/**
 * The credit lines on the right of the detail hero, in the Apple TV style:
 * a muted label followed by the names, each name a link to that person.
 */
export const HeroCredits: React.FC<HeroCreditsProps> = ({
  leadLabel = 'Director',
  leads = [],
  cast = [],
  onPersonClick,
  onPersonSearch,
}) => {
  const people = (list: HeroPerson[]) =>
    list.map((person, i) => (
      <React.Fragment key={`${person.id ?? person.name}-${i}`}>
        {i > 0 && <span className="text-white/55">, </span>}
        <button
          type="button"
          onClick={() => {
            if (person.id != null && onPersonClick) onPersonClick(person.id, person.name);
            else onPersonSearch?.(person.name);
          }}
          className="text-white/90 transition-colors hover:text-plex-orange focus:outline-none focus-visible:text-plex-orange"
        >
          {person.name}
        </button>
      </React.Fragment>
    ));

  const validLeads = leads.filter((p) => p.name && p.name !== 'Unknown');
  if (validLeads.length === 0 && cast.length === 0) return null;

  return (
    <div data-testid="detail-hero-credits" className="max-w-xs space-y-1 text-left text-sm leading-snug drop-shadow xl:max-w-sm">
      {cast.length > 0 && (
        <p>
          <span className="text-white/55">Starring </span>
          {people(cast)}
        </p>
      )}
      {validLeads.length > 0 && (
        <p>
          <span className="text-white/55">{leadLabel} </span>
          {people(validLeads)}
        </p>
      )}
    </div>
  );
};
HeroCredits.displayName = 'HeroCredits';

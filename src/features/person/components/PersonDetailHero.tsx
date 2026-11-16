/**
 * PersonDetailHero
 *
 * The desktop header for a person, built on the same DetailHero as the movie,
 * show and season pages. A person has no trailer or clear logo, so the hero
 * uses the backdrop of their best-known work, a round profile photo above the
 * name, and the biography as the overview.
 */

import React, { useMemo } from 'react';
import { User } from 'lucide-react';
import { DetailHero } from '../../../shared/components/detail-hero';
import { Movie, PersonCredit, PersonDetails, TVShow } from '../../../shared/types';
import { getProfileUrl } from '../../../shared/utils/posterUtils';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { PersonActions } from '../../personalization/components/PersonActions';
import { creditToContentItem, generateKnownForCredits } from '../utils/knownFor';
import { ageBetween, formatLongDate, pickPersonBackdrop, toDate } from '../utils/personHero';

interface PersonDetailHeroProps {
  person: PersonDetails;
  /** Back and close buttons, pinned to the hero's corner like the other detail pages. */
  topActions?: React.ReactNode;
}

const creditTitle = (credit: PersonCredit) => credit.title || credit.name || 'Untitled';

export const PersonDetailHero: React.FC<PersonDetailHeroProps> = ({ person, topActions }) => {
  const { navigateToMovie, navigateToTVShow } = useDetailsNavigation();
  const backdrop = useMemo(() => pickPersonBackdrop(person), [person]);
  const profileUrl = getProfileUrl(person.profile_path, 'h632');

  const birth = toDate(person.birthday);
  const death = toDate(person.deathday);

  const metadata: React.ReactNode[] = [];
  if (person.known_for_department) metadata.push(<span key="dept">{person.known_for_department}</span>);
  if (birth && death) {
    metadata.push(
      <span key="life">
        {birth.getUTCFullYear()}–{death.getUTCFullYear()}
      </span>,
    );
  } else if (birth) {
    metadata.push(<span key="age">Age {ageBetween(birth, new Date())}</span>);
  }

  const openCredit = (credit: PersonCredit) => {
    const item = creditToContentItem(credit);
    if (credit.media_type === 'tv') navigateToTVShow({ tvShow: item as TVShow, context: 'list' });
    else navigateToMovie({ movie: item as Movie, context: 'list' });
  };

  const knownFor = useMemo(() => generateKnownForCredits(person).slice(0, 3), [person]);

  const facts: { label: string; value: React.ReactNode }[] = [];
  if (birth) {
    facts.push({
      label: 'Born',
      value: `${formatLongDate(birth)}${person.place_of_birth ? ` in ${person.place_of_birth}` : ''}`,
    });
  }
  if (death) facts.push({ label: 'Died', value: `${formatLongDate(death)} (age ${birth ? ageBetween(birth, death) : '?'})` });
  if (knownFor.length > 0) {
    facts.push({
      label: 'Known for',
      value: knownFor.map((credit, i) => (
        <React.Fragment key={`${credit.media_type}-${credit.id}`}>
          {i > 0 && <span className="text-white/55">, </span>}
          <button
            type="button"
            onClick={() => openCredit(credit)}
            className="text-white/90 transition-colors hover:text-plex-orange focus:outline-none focus-visible:text-plex-orange"
          >
            {creditTitle(credit)}
          </button>
        </React.Fragment>
      )),
    });
  }

  const aside =
    facts.length > 0 ? (
      <div data-testid="person-hero-facts" className="max-w-xs space-y-1 text-left text-sm leading-snug drop-shadow xl:max-w-sm">
        {facts.map((fact) => (
          <p key={fact.label}>
            <span className="text-white/55">{fact.label} </span>
            <span className="text-white/90">{fact.value}</span>
          </p>
        ))}
      </div>
    ) : null;

  const portrait = (
    <div
      data-testid="person-hero-portrait"
      className="h-36 w-36 overflow-hidden rounded-full border border-white/20 bg-white/10 shadow-[0_8px_32px_rgba(0,0,0,0.5)] xl:h-44 xl:w-44"
    >
      {profileUrl ? (
        <img src={profileUrl} alt="" className="h-full w-full object-cover object-[center_20%]" />
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <User className="h-14 w-14 text-white/50" />
        </div>
      )}
    </div>
  );

  return (
    <DetailHero
      title={person.name}
      backdropUrl={backdrop?.url ?? null}
      eyebrow={portrait}
      metadata={metadata}
      overview={person.biography}
      topActions={topActions}
      aside={aside}
    >
      <PersonActions personId={person.id} />
    </DetailHero>
  );
};

PersonDetailHero.displayName = 'PersonDetailHero';

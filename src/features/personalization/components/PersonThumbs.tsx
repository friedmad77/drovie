import React from 'react';
import { useExplicitMark } from '../hooks/useExplicitMark';
import { CardThumbs } from './CardThumbs';

interface PersonThumbsProps {
  personId: number | undefined;
  /** Extra classes applied to the overlay container (positioning). */
  className?: string;
}

// Thin wrapper around CardThumbs for actor/person cards. Fetches the explicit
// mark + toggle callbacks from the per-person store and hands them to the
// shared visual component, so actor cards inherit the same bare-icon
// persistent state (outline + drop shadow) that movie/tv cards use.
// The parent card is expected to apply the `group` class — both CastSection
// and PopularPeopleSection already do.
export const PersonThumbs: React.FC<PersonThumbsProps> = ({ personId, className }) => {
  const { mark, toggleLike, toggleDislike } = useExplicitMark(personId, 'person');

  if (!personId) return null;

  return (
    <CardThumbs
      likeMark={mark}
      onToggleLike={toggleLike}
      onToggleDislike={toggleDislike}
      className={className}
      collapseAlign="center"
    />
  );
};

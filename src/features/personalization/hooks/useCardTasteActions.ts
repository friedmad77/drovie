import { useAuth } from '../../authentication/AuthContext';
import { useExplicitMark } from './useExplicitMark';
import type { MediaType } from '../types';

// Bundles the like/dislike wiring that every card passes to CardActionsMenu.
// Callbacks are undefined for anonymous visitors so the menu hides them.
export function useCardTasteActions(tmdbId: number | undefined, mediaType: MediaType) {
  const { user } = useAuth();
  const { mark, toggleLike, toggleDislike } = useExplicitMark(tmdbId, mediaType);

  return {
    likeMark: mark,
    onToggleLike: user ? toggleLike : undefined,
    onToggleDislike: user ? toggleDislike : undefined,
  };
}

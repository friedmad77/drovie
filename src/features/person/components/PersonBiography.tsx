/**
 * PersonBiography
 *
 * Expandable biography section with "Read more" functionality.
 * Truncates to ~3 sentences initially for a clean UI.
 */

import React, { useState, useMemo } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface PersonBiographyProps {
  biography?: string;
  className?: string;
}

/**
 * Truncate text to approximately N sentences
 */
const truncateToSentences = (text: string, maxSentences: number = 3): { truncated: string; isTruncated: boolean } => {
  if (!text) return { truncated: '', isTruncated: false };

  // Split by sentence endings (., !, ?) followed by space or end of string
  const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];

  if (sentences.length <= maxSentences) {
    return { truncated: text, isTruncated: false };
  }

  const truncated = sentences.slice(0, maxSentences).join(' ').trim();
  return { truncated, isTruncated: true };
};

export const PersonBiography: React.FC<PersonBiographyProps> = ({
  biography,
  className = '',
}) => {
  const [isExpanded, setIsExpanded] = useState(false);

  const { truncated, isTruncated } = useMemo(() => {
    return truncateToSentences(biography || '', 3);
  }, [biography]);

  if (!biography) {
    return null;
  }

  const displayText = isExpanded ? biography : truncated;

  return (
    <div className={`${className}`}>
      <h2 className="text-xl font-semibold text-white mb-3">Biography</h2>

      <div className="relative">
        <p className="text-gray-300 leading-relaxed whitespace-pre-line">
          {displayText}
        </p>

        {isTruncated && (
          <button
            onClick={() => setIsExpanded(!isExpanded)}
            className="mt-2 flex items-center gap-1 text-orange-400 hover:text-orange-300 transition-colors text-sm font-medium"
          >
            {isExpanded ? (
              <>
                <span>Show less</span>
                <ChevronUp className="w-4 h-4" />
              </>
            ) : (
              <>
                <span>Read more</span>
                <ChevronDown className="w-4 h-4" />
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
};

PersonBiography.displayName = 'PersonBiography';

import React from 'react';

interface BookmarkIconProps {
  className?: string;
  size?: number;
  filled?: boolean;
}

export const BookmarkIcon: React.FC<BookmarkIconProps> = ({ 
  className = '', 
  size = 24,
  filled = false
}) => {
  return (
    <svg 
      xmlns="http://www.w3.org/2000/svg" 
      height={`${size}px`} 
      viewBox="0 -960 960 960" 
      width={`${size}px`} 
      fill="currentColor"
      className={className}
    >
      {filled ? (
        // Filled bookmark
        <path d="M200-120v-640q0-33 23.5-56.5T280-840h400q33 0 56.5 23.5T760-760v640L480-240 200-120Z"/>
      ) : (
        // Unfilled bookmark (outline)
        <path d="M200-120v-640q0-33 23.5-56.5T280-840h400q33 0 56.5 23.5T760-760v640L480-240 200-120Zm80-122 200-86 200 86v-518H280v518Zm0-518h400-400Z"/>
      )}
    </svg>
  );
};


import React from 'react';

interface CardProps {
  children: React.ReactNode;
  className?: string;
  hover?: boolean;
  onClick?: () => void;
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(({
  children,
  className = '',
  hover = false,
  onClick,
}, ref) => {
  return (
    <div
      ref={ref}
      className={`bg-plex-dark rounded-xl shadow-lg border border-plex-gray ${
        hover ? 'hover:shadow-xl hover:-translate-y-1 transition-all duration-300' : ''
      } ${className}`}
      onClick={onClick}
    >
      {children}
    </div>
  );
});

Card.displayName = 'Card';
import React from 'react';
import { Link } from 'react-router-dom';
import { Home } from './icons';
import { BreadcrumbItem } from '../../contexts/BreadcrumbContext';

interface BreadcrumbsProps {
  breadcrumbs: BreadcrumbItem[];
  onHomeClick?: () => void;
  onBreadcrumbClick?: (crumb: BreadcrumbItem) => void;
  className?: string;
}

/**
 * Reusable breadcrumb navigation component
 * Displays Home link followed by breadcrumb items with separators
 */
export const Breadcrumbs: React.FC<BreadcrumbsProps> = ({
  breadcrumbs,
  onHomeClick,
  onBreadcrumbClick,
  className = ''
}) => {
  if (breadcrumbs.length === 0) {
    return null;
  }

  return (
    <nav className={`flex items-center text-sm ${className}`}>
      <Link 
        to="/"
        onClick={onHomeClick}
        className="text-white hover:text-plex-orange transition-colors flex items-center"
      >
        <Home className="w-4 h-4 mr-1" />
        Home
      </Link>
      {breadcrumbs.map((crumb, index) => (
        <React.Fragment key={crumb.id}>
          <span className="text-gray-400 mx-2">&gt;</span>
          {index === breadcrumbs.length - 1 ? (
            <span className="text-white">
              {crumb.name}
            </span>
          ) : (
            <button
              onClick={() => onBreadcrumbClick?.(crumb)}
              className="text-white hover:text-plex-orange transition-colors"
            >
              {crumb.name}
            </button>
          )}
        </React.Fragment>
      ))}
    </nav>
  );
};


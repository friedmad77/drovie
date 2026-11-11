import React from 'react';
import { Heart } from '../ui/icons';

export const Footer: React.FC = () => {
  return (
    <footer className="hidden lg:block bg-plex-dark border-t border-plex-gray mt-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="flex items-center justify-center space-x-2 text-gray-400">
          <span>Made with</span>
          <Heart className="h-4 w-4 text-red-500 fill-current" />
          <span> by Dave with help from Claude.ai</span>
        </div>
      </div>
    </footer>
  );
};
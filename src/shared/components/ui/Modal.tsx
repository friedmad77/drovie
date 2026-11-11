import React, { useEffect } from 'react';
import { X } from './icons';
import { Button } from './Button';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string | React.ReactNode;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
}

const sizeClasses = {
  sm: 'max-w-md',
  md: 'max-w-2xl',
  lg: 'max-w-4xl',
  xl: 'max-w-6xl',
  full: 'max-w-full mx-4'
};

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  headerActions,
  children,
  size = 'lg'
}) => {
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }

    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-center items-center">
      {/* Background overlay */}
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Modal container - offset for sidebar on desktop */}
      <div className="relative w-full h-full flex justify-center items-center p-4 py-[10vh] lg:pl-64">
        <div
          className={`w-full ${sizeClasses[size]} max-h-[80vh] overflow-hidden flex flex-col bg-plex-darker rounded-lg border border-white/10 shadow-2xl`}
        >
          {/* Header */}
          {title && (
            <div className="flex items-center justify-between p-6 border-b border-white/10 bg-white/[0.03]">
              <div className="text-xl font-semibold text-white">
                {title}
              </div>
              <div className="flex items-center space-x-4">
                {headerActions}
                <Button
                  variant="ghost"
                  onClick={onClose}
                  className="text-gray-400 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </Button>
              </div>
            </div>
          )}

          {/* Content */}
          <div className="overflow-y-auto flex-1 bg-plex-darker">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
};
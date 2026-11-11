import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Search } from './icons';
import { useViewportDetection } from '../../hooks/useViewportDetection';
import { BottomDrawer } from './BottomDrawer';

interface CardActionsMenuProps {
  onCancelRequest?: () => void;
  canCancelRequest?: boolean;
  onTorrentSearch?: () => void;
  canTorrentSearch?: boolean;
  onCancelDownload?: () => void;
  canCancelDownload?: boolean;
  isLoading?: boolean;
}

interface MenuAction {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  destructive?: boolean;
  disabled?: boolean;
  active?: boolean;
}

type MenuVariant = 'drawer' | 'dropdown';

const ActionMenuItem: React.FC<{
  action: MenuAction;
  variant: MenuVariant;
  isLoading: boolean;
}> = ({ action, variant, isLoading }) => {
  const isDisabled = action.disabled || isLoading;

  const sizeClasses = variant === 'drawer'
    ? 'px-4 py-4 space-x-4 text-base rounded-xl'
    : 'px-3 py-2 space-x-3 text-sm';
  const iconSize = variant === 'drawer' ? 'w-5 h-5' : 'w-4 h-4';

  let colorClasses: string;
  if (action.destructive) {
    colorClasses = variant === 'drawer'
      ? 'text-red-300 bg-red-900/20 hover:bg-red-900/40'
      : 'text-red-300 hover:bg-red-900/30 hover:text-red-200';
  } else if (action.active) {
    colorClasses = variant === 'drawer'
      ? 'text-plex-orange bg-plex-orange/10 hover:bg-plex-orange/20'
      : 'text-plex-orange hover:bg-plex-orange/10';
  } else {
    colorClasses = variant === 'drawer'
      ? 'text-gray-200 bg-white/5 hover:bg-white/10'
      : 'text-gray-300 hover:bg-gray-700 hover:text-white';
  }

  return (
    <button
      onClick={action.onClick}
      disabled={isDisabled}
      className={`
        w-full flex items-center text-left transition-colors
        ${sizeClasses}
        ${colorClasses}
        ${isDisabled ? 'opacity-50 cursor-not-allowed' : ''}
      `}
    >
      <action.icon className={`${iconSize} flex-shrink-0`} />
      <span>{action.label}</span>
    </button>
  );
};

export const CardActionsMenu: React.FC<CardActionsMenuProps> = ({
  onCancelRequest,
  canCancelRequest = false,
  onTorrentSearch,
  canTorrentSearch = false,
  onCancelDownload,
  canCancelDownload = false,
  isLoading = false
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState({ top: 0, left: 0 });
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const { isMobile, isTablet } = useViewportDetection();
  const useBottomDrawer = isMobile || isTablet;

  const actions: MenuAction[] = useMemo(() => {
    const menuActions: MenuAction[] = [];

    if (canTorrentSearch && onTorrentSearch) {
      menuActions.push({
        label: 'Torrent Search',
        icon: Search,
        onClick: () => {
          onTorrentSearch();
          setIsOpen(false);
        }
      });
    }

    if (canCancelDownload && onCancelDownload) {
      menuActions.push({
        label: 'Cancel Download',
        icon: X,
        onClick: () => {
          onCancelDownload();
          setIsOpen(false);
        },
        destructive: true
      });
    }

    if (canCancelRequest && onCancelRequest) {
      menuActions.push({
        label: 'Cancel Request',
        icon: X,
        onClick: () => {
          onCancelRequest();
          setIsOpen(false);
        },
        destructive: true
      });
    }

    return menuActions;
  }, [
    canCancelRequest,
    onCancelRequest,
    canTorrentSearch,
    onTorrentSearch,
    canCancelDownload,
    onCancelDownload
  ]);

  const calculateMenuPosition = useCallback(() => {
    if (buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      const menuHeight = actions.length * 40 + 8;
      const gap = 8;
      const spaceBelow = window.innerHeight - rect.bottom - gap;
      const spaceAbove = rect.top - gap;
      const shouldPositionBelow = spaceBelow >= menuHeight || spaceBelow >= spaceAbove;

      setMenuPosition({
        top: shouldPositionBelow ? rect.bottom + gap : rect.top - menuHeight - gap,
        // 192px (w-48) aligns menu right edge with button right edge
        left: rect.right - 192
      });
    }
  }, [actions.length]);

  useEffect(() => {
    if (!isOpen || useBottomDrawer) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(event.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    const handlePageScroll = () => {
      calculateMenuPosition();
    };

    const handleResize = () => {
      calculateMenuPosition();
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('scroll', handlePageScroll, true);
    window.addEventListener('resize', handleResize);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('scroll', handlePageScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [isOpen, useBottomDrawer, calculateMenuPosition]);

  if (actions.length === 0) {
    return null;
  }

  const handleButtonClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isOpen && !useBottomDrawer) {
      calculateMenuPosition();
    }
    setIsOpen(!isOpen);
  };

  return (
    // BottomDrawer / dropdown render via portal, but React synthetic events
    // still bubble through the React tree — catch clicks here so the parent
    // card's onClick doesn't fire when interacting with the menu.
    <div className="relative" onClick={(e) => e.stopPropagation()}>
      <button
        ref={buttonRef}
        onClick={handleButtonClick}
        className="p-1.5 text-white/70 hover:text-white hover:bg-white/10 rounded-md transition-colors"
        aria-label="More actions"
        disabled={isLoading}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          height="24px"
          viewBox="0 -960 960 960"
          width="24px"
          fill="currentColor"
          className="w-6 h-6"
        >
          <path d="M480-160q-33 0-56.5-23.5T400-240q0-33 23.5-56.5T480-320q33 0 56.5 23.5T560-240q0 33-23.5 56.5T480-160Zm0-240q-33 0-56.5-23.5T400-480q0-33 23.5-56.5T480-560q33 0 56.5 23.5T560-480q0 33-23.5 56.5T480-400Zm0-240q-33 0-56.5-23.5T400-720q0-33 23.5-56.5T480-800q33 0 56.5 23.5T560-720q0 33-23.5 56.5T480-640Z"/>
        </svg>
      </button>

      {useBottomDrawer && (
        <BottomDrawer
          isOpen={isOpen}
          onClose={() => setIsOpen(false)}
          title="Actions"
        >
          <div className="space-y-2">
            {actions.map((action, index) => (
              <ActionMenuItem
                key={index}
                action={action}
                variant="drawer"
                isLoading={isLoading}
              />
            ))}
          </div>
        </BottomDrawer>
      )}

      {/* Portal escapes the card's stacking context so the dropdown can overflow */}
      {!useBottomDrawer && isOpen && createPortal(
        <div
          ref={menuRef}
          onClick={(e) => e.stopPropagation()}
          data-card-actions-menu="true"
          className="fixed w-48 bg-black/40 backdrop-blur-xl border border-white/20 rounded-lg shadow-xl z-[9999]"
          style={{
            top: menuPosition.top,
            left: menuPosition.left
          }}
        >
          <div className="py-1">
            {actions.map((action, index) => (
              <ActionMenuItem
                key={index}
                action={action}
                variant="dropdown"
                isLoading={isLoading}
              />
            ))}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, ChevronLeft } from '../../../../shared/components/ui/icons';
import { useSafeAreaInsets } from '../../../../shared/hooks/useSafeAreaInsets';

export type DrawerContentType = 'torrent-selector' | 'season-pack' | 'log-viewer' | null;

interface BulkSearchDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}

/**
 * BulkSearchDrawer - Mobile drawer component for bulk search modals
 *
 * This component provides a right-side drawer with slide-in animation
 * that hosts modal content for the bulk torrent search page on mobile.
 *
 * Features:
 * - Slides in from the right (full screen)
 * - Swipe-right-to-close gesture on the header
 * - Safe area padding for iOS PWA
 * - Backdrop with fade animation
 */
export const BulkSearchDrawer: React.FC<BulkSearchDrawerProps> = ({
  isOpen,
  onClose,
  title,
  children
}) => {
  const [isAnimating, setIsAnimating] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const dragStartXRef = useRef(0);
  const lastMoveXRef = useRef(0);
  const lastMoveTimeRef = useRef(0);
  const drawerWidthRef = useRef<number>(0);
  const drawerRef = useRef<HTMLDivElement>(null);

  const { bottomHeightStyle } = useSafeAreaInsets();

  // Handle open animation
  useEffect(() => {
    if (isOpen) {
      // Capture drawer width
      drawerWidthRef.current = window.innerWidth;

      // Prevent body scroll
      document.body.style.overflow = 'hidden';

      // Trigger slide-in animation
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setIsAnimating(true);
        });
      });
    } else {
      setIsAnimating(false);
      document.body.style.overflow = '';
    }

    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  // Handle close with animation
  const handleClose = useCallback(() => {
    setIsAnimating(false);
    setTimeout(onClose, 300);
  }, [onClose]);

  // Gesture handling for swipe-right-to-close
  const shouldStartDrag = useCallback((target: EventTarget | null) => {
    const el = target as HTMLElement | null;
    return Boolean(el?.closest?.('[data-bulk-drawer-handle="true"]'));
  }, []);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (!isAnimating) return;
    if (e.pointerType !== 'touch') return;
    if (!shouldStartDrag(e.target)) return;

    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setIsDragging(true);
    setDragOffsetX(0);
    dragStartXRef.current = e.clientX;
    lastMoveXRef.current = e.clientX;
    lastMoveTimeRef.current = performance.now();
  }, [isAnimating, shouldStartDrag]);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (!isDragging) return;
    if (e.pointerType !== 'touch') return;
    e.preventDefault();

    // Only allow dragging to the right (positive delta)
    const delta = e.clientX - dragStartXRef.current;
    setDragOffsetX(delta > 0 ? delta : 0);
    lastMoveXRef.current = e.clientX;
    lastMoveTimeRef.current = performance.now();
  }, [isDragging]);

  const endDrag = useCallback((e: React.PointerEvent) => {
    if (!isDragging) return;
    if (e.pointerType !== 'touch') return;

    const w = drawerWidthRef.current || window.innerWidth;
    const totalDelta = Math.max(0, dragOffsetX);

    // Velocity calculation (rightward pixels/ms)
    const now = performance.now();
    const dt = Math.max(1, now - lastMoveTimeRef.current);
    const dx = e.clientX - lastMoveXRef.current;
    const velocity = Math.max(0, dx / dt);

    // Close if dragged far enough (30% of width) or fast enough
    const shouldClose = totalDelta > w * 0.3 || velocity > 0.8;
    setIsDragging(false);
    setDragOffsetX(0);

    if (shouldClose) {
      handleClose();
    }
  }, [dragOffsetX, handleClose, isDragging]);

  // Handle escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        handleClose();
      }
    };

    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, handleClose]);

  // Calculate transform for animation (slides from right)
  const getDrawerTransform = () => {
    if (!isAnimating) {
      return 'translateX(100%)';
    }
    if (isDragging) {
      return `translateX(${dragOffsetX}px)`;
    }
    return 'translateX(0)';
  };

  // Calculate backdrop opacity
  const getBackdropOpacity = () => {
    if (!isAnimating) return 0;
    if (!isDragging) return 1;
    const w = drawerWidthRef.current || window.innerWidth;
    const progress = Math.min(dragOffsetX / (w * 0.5), 1);
    return 1 - progress;
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[10000]">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity duration-300"
        style={{ opacity: getBackdropOpacity() }}
        onClick={handleClose}
      />

      {/* Drawer - Full screen, slides from right */}
      <div
        ref={drawerRef}
        className={`fixed inset-0 bg-plex-dark flex flex-col transform transition-transform ease-out ${
          isDragging ? 'duration-0' : 'duration-300'
        }`}
        style={{
          transform: getDrawerTransform(),
          touchAction: isDragging ? 'none' : 'pan-x',
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {/* Safe area top padding */}
        <div className="bg-plex-dark flex-shrink-0" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }} />

        {/* Header */}
        <div
          data-bulk-drawer-handle="true"
          className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-plex-dark flex-shrink-0"
          style={{ touchAction: 'none' }}
        >
          <button
            onClick={handleClose}
            className="p-2 -ml-2 text-gray-400 hover:text-white transition-colors rounded-full"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
          <h2 className="text-lg font-semibold text-white flex-1 text-center truncate px-2">
            {title}
          </h2>
          <button
            onClick={handleClose}
            className="p-2 -mr-2 text-gray-400 hover:text-white transition-colors rounded-full"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain">
          {children}
        </div>

        {/* Safe area padding */}
        <div style={bottomHeightStyle} />
      </div>
    </div>,
    document.body
  );
};

export default BulkSearchDrawer;

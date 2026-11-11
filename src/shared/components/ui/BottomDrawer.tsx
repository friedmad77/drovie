import React, { useState, useEffect, useCallback, useRef, useMemo, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from './icons';
import { useSafeAreaInsets } from '../../hooks/useSafeAreaInsets';

interface BottomDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  zIndex?: number;
  backdropZIndex?: number;
}

/**
 * Reusable bottom drawer component for mobile/tablet
 * Slides up from bottom with backdrop and safe area handling
 * Supports pull-down-to-close gesture on touch devices
 */
export const BottomDrawer: React.FC<BottomDrawerProps> = ({
  isOpen,
  onClose,
  title,
  children,
  zIndex = 460,
  backdropZIndex = 450
}) => {
  const [isAnimating, setIsAnimating] = useState(false);
  // Use JavaScript-measured safe area to avoid iOS PWA env() bugs
  const { bottomHeightStyle } = useSafeAreaInsets();

  // Pull-down-to-close gesture state
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartYRef = useRef(0);
  const lastMoveYRef = useRef(0);
  const lastMoveTimeRef = useRef(0);
  const drawerHeightRef = useRef<number>(0);
  const drawerRef = useRef<HTMLDivElement>(null);

  const isTouchDevice = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  }, []);

  // Handle drawer animation
  useEffect(() => {
    if (isOpen) {
      // Capture height for drag-close animation
      requestAnimationFrame(() => {
        const h = drawerRef.current?.getBoundingClientRect().height;
        drawerHeightRef.current = h || 300;
      });

      // Use double requestAnimationFrame to ensure DOM is ready
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setIsAnimating(true);
        });
      });
    } else {
      setIsAnimating(false);
    }
  }, [isOpen]);

  // Handle closing drawer with animation
  const handleClose = useCallback(() => {
    setIsAnimating(false);
    setTimeout(() => {
      onClose();
    }, 300); // Match transition duration
  }, [onClose]);

  // Determine if drag should start - only from handle area
  const shouldStartDrag = (target: EventTarget | null) => {
    if (!isTouchDevice) return false;
    const el = target as HTMLElement | null;
    const startedOnHandle = Boolean(el?.closest?.('[data-bottom-drawer-handle="true"]'));
    return startedOnHandle;
  };

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (!isAnimating) return;
    if (e.pointerType !== 'touch') return;
    if (!shouldStartDrag(e.target)) return;

    // Prevent browser from interpreting this as a scroll gesture
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setIsDragging(true);
    setDragOffsetY(0);
    dragStartYRef.current = e.clientY;
    lastMoveYRef.current = e.clientY;
    lastMoveTimeRef.current = performance.now();
  }, [isAnimating]);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (!isDragging) return;
    if (e.pointerType !== 'touch') return;
    e.preventDefault();

    const delta = e.clientY - dragStartYRef.current;
    setDragOffsetY(delta > 0 ? delta : 0);
    lastMoveYRef.current = e.clientY;
    lastMoveTimeRef.current = performance.now();
  }, [isDragging]);

  const endDrag = useCallback((e: React.PointerEvent) => {
    if (!isDragging) return;
    if (e.pointerType !== 'touch') return;

    const h = drawerHeightRef.current || 300;
    const totalDelta = Math.max(0, dragOffsetY);

    // Velocity estimate (downward pixels/ms)
    const now = performance.now();
    const dt = Math.max(1, now - lastMoveTimeRef.current);
    const dy = e.clientY - lastMoveYRef.current;
    const velocity = Math.max(0, dy / dt);

    // Close if dragged far enough or fast enough
    const shouldClose = totalDelta > Math.min(100, h * 0.3) || velocity > 0.8;
    setIsDragging(false);
    setDragOffsetY(0);

    if (shouldClose) {
      handleClose();
    }
  }, [dragOffsetY, handleClose, isDragging]);

  // Calculate drawer transform
  const getDrawerTransform = () => {
    if (!isAnimating) return 'translateY(100%)';
    if (isDragging) return `translateY(${Math.max(0, dragOffsetY)}px)`;
    return 'translateY(0)';
  };

  // Calculate backdrop opacity
  const getBackdropOpacity = () => {
    if (!isAnimating) return 0;
    if (!isDragging) return 1;
    const h = drawerHeightRef.current || 300;
    const progress = Math.min(dragOffsetY / (h * 0.5), 1);
    return 1 - progress;
  };

  if (!isOpen) {
    return null;
  }

  return createPortal(
    <>
      {/* Drawer backdrop */}
      <div
        className="fixed inset-0 bg-black/50 transition-opacity duration-300"
        style={{ zIndex: backdropZIndex, opacity: getBackdropOpacity() }}
        onClick={handleClose}
      />
      {/* Drawer content - slides up from bottom */}
      <div
        ref={drawerRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className={`fixed bottom-0 left-0 right-0 bg-black/40 backdrop-blur-xl border-t border-white/20 rounded-t-2xl shadow-2xl transition-transform ease-out ${
          isDragging ? 'duration-0' : 'duration-300'
        }`}
        style={{
          zIndex,
          transform: getDrawerTransform(),
          touchAction: isDragging ? 'none' : 'pan-y',
        }}
      >
        {/* Handle bar - draggable area */}
        <div
          className="cursor-grab active:cursor-grabbing"
          data-bottom-drawer-handle="true"
          style={{ touchAction: 'none' }}
        >
          <div className="flex justify-center pt-3 pb-1">
            <div className="w-10 h-1 bg-white/40 rounded-full" />
          </div>
          <div className="px-4 pb-4">
            {/* Centered title with close button */}
            <div className="relative flex items-center justify-center py-2 mb-2">
              <h3 className="text-lg font-semibold text-white">{title}</h3>
              <button
                onClick={handleClose}
                className="absolute right-0 p-1 text-gray-400 hover:text-white transition-colors"
                aria-label="Close drawer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
        {/* Content - not part of drag handle */}
        <div className="px-4 pb-4 -mt-4">
          {children}
        </div>
        {/* Safe area padding - uses JS-measured value to avoid iOS PWA bugs */}
        <div style={bottomHeightStyle} />
      </div>
    </>,
    document.body
  );
};


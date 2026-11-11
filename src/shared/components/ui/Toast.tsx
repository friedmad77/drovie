import { useEffect, useRef } from 'react';
import { useUI } from '../../contexts/UIContext';
import type { ToastState } from '../../contexts/UIContext';

interface ToastItemProps {
  toast: ToastState;
}

const getToastStyles = (type: ToastState['type']) => {
  const baseStyles = 'pointer-events-auto max-w-md px-6 py-4 rounded-lg shadow-2xl backdrop-blur-sm border animate-slide-in-right flex items-start gap-3';

  switch (type) {
    case 'success':
      return `${baseStyles} bg-green-900/95 border-green-500 text-green-100`;
    case 'error':
      return `${baseStyles} bg-red-900/95 border-red-500 text-red-100`;
    case 'warning':
      return `${baseStyles} bg-yellow-900/95 border-yellow-500 text-yellow-100`;
    case 'info':
    default:
      return `${baseStyles} bg-blue-900/95 border-blue-500 text-blue-100`;
  }
};

const getIcon = (type: ToastState['type']) => {
  switch (type) {
    case 'success':
      return (
        <svg className="w-6 h-6 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      );
    case 'error':
      return (
        <svg className="w-6 h-6 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      );
    case 'warning':
      return (
        <svg className="w-6 h-6 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
        </svg>
      );
    case 'info':
    default:
      return (
        <svg className="w-6 h-6 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      );
  }
};

const ToastItem: React.FC<ToastItemProps> = ({ toast }) => {
  const { toast: toastApi } = useUI();
  const { id, message, type, duration, action } = toast;

  // hideToast comes from a useMemo([state, dispatch]) — its reference flips on every
  // unrelated dispatch (modal opens, loading flag, sibling toast arriving). Capturing
  // it in a ref keeps the auto-dismiss effect's dep set stable at [id, duration] so
  // the timer isn't constantly cleared and restarted.
  const hideToastRef = useRef(toastApi.hideToast);
  hideToastRef.current = toastApi.hideToast;

  useEffect(() => {
    const timer = setTimeout(() => {
      hideToastRef.current(id);
    }, duration);
    return () => clearTimeout(timer);
  }, [id, duration]);

  return (
    <div className={getToastStyles(type)} data-testid={`toast-${id}`}>
      {getIcon(type)}
      <div className="flex-1">
        <p className="text-sm font-medium leading-relaxed">{message}</p>
      </div>
      {action && (
        <button
          type="button"
          onClick={() => {
            action.onClick();
            toastApi.hideToast(id);
          }}
          className="flex-shrink-0 ml-2 px-3 py-1 rounded text-sm font-semibold underline hover:no-underline"
        >
          {action.label}
        </button>
      )}
      <button
        type="button"
        onClick={() => toastApi.hideToast(id)}
        className="flex-shrink-0 ml-2 text-white/70 hover:text-white transition-colors"
        aria-label="Close notification"
      >
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
};

export const Toast = () => {
  const { state } = useUI();

  if (state.toasts.length === 0) {
    return null;
  }

  return (
    <div className="fixed top-4 right-4 z-50 flex flex-col gap-2 pointer-events-none">
      {state.toasts.map(toast => (
        <ToastItem key={toast.id} toast={toast} />
      ))}
    </div>
  );
};

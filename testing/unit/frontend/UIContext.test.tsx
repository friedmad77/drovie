import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { UIProvider, useUI } from '../../../src/shared/contexts/UIContext';

// Test component
const TestComponent = () => {
  const ui = useUI();
  return (
    <div>
      <div data-testid="trailer-modal-open">{ui.state.modals.trailerModal.isOpen ? 'true' : 'false'}</div>
      <div data-testid="processing-modal-open">{ui.state.modals.processingModal.isOpen ? 'true' : 'false'}</div>
      <div data-testid="toast-visible">{ui.state.toasts.length > 0 ? 'true' : 'false'}</div>
      <div data-testid="toast-message">{ui.state.toasts[0]?.message ?? ''}</div>
      <div data-testid="global-loading">{ui.state.loading.global ? 'true' : 'false'}</div>
    </div>
  );
};

describe('UIContext', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Initialization', () => {
    it('should provide UI context', () => {
      render(
        <UIProvider>
          <TestComponent />
        </UIProvider>
      );

      expect(screen.getByTestId('trailer-modal-open')).toBeTruthy();
      expect(screen.getByTestId('toast-visible')).toBeTruthy();
    });

    it('should initialize with default state', () => {
      render(
        <UIProvider>
          <TestComponent />
        </UIProvider>
      );

      expect(screen.getByTestId('trailer-modal-open').textContent).toBe('false');
      expect(screen.getByTestId('processing-modal-open').textContent).toBe('false');
      expect(screen.getByTestId('toast-visible').textContent).toBe('false');
      expect(screen.getByTestId('global-loading').textContent).toBe('false');
    });
  });

  describe('Trailer Modal', () => {
    it('should open trailer modal', () => {
      const TestModalComponent = () => {
        const ui = useUI();
        return (
          <div>
            <button onClick={() => ui.modals.openTrailerModal('123', 'abc-key')} data-testid="open-button">
              Open
            </button>
            <div data-testid="modal-open">{ui.state.modals.trailerModal.isOpen ? 'true' : 'false'}</div>
            <div data-testid="movie-id">{ui.state.modals.trailerModal.movieId || 'null'}</div>
            <div data-testid="trailer-key">{ui.state.modals.trailerModal.trailerKey || 'null'}</div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestModalComponent />
        </UIProvider>
      );

      const openButton = screen.getByTestId('open-button');
      act(() => {
        openButton.click();
      });

      expect(screen.getByTestId('modal-open').textContent).toBe('true');
      expect(screen.getByTestId('movie-id').textContent).toBe('123');
      expect(screen.getByTestId('trailer-key').textContent).toBe('abc-key');
    });

    it('should close trailer modal', () => {
      const TestModalComponent = () => {
        const ui = useUI();
        return (
          <div>
            <button onClick={() => ui.modals.openTrailerModal('123', 'abc-key')} data-testid="open-button">
              Open
            </button>
            <button onClick={() => ui.modals.closeTrailerModal()} data-testid="close-button">
              Close
            </button>
            <div data-testid="modal-open">{ui.state.modals.trailerModal.isOpen ? 'true' : 'false'}</div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestModalComponent />
        </UIProvider>
      );

      const openButton = screen.getByTestId('open-button');
      act(() => {
        openButton.click();
      });

      expect(screen.getByTestId('modal-open').textContent).toBe('true');

      const closeButton = screen.getByTestId('close-button');
      act(() => {
        closeButton.click();
      });

      expect(screen.getByTestId('modal-open').textContent).toBe('false');
    });
  });

  describe('Processing Modal', () => {
    it('should open processing modal', () => {
      const TestModalComponent = () => {
        const ui = useUI();
        return (
          <div>
            <button onClick={() => ui.modals.openProcessingModal('Test Movie', '/poster.jpg')} data-testid="open-button">
              Open
            </button>
            <div data-testid="modal-open">{ui.state.modals.processingModal.isOpen ? 'true' : 'false'}</div>
            <div data-testid="movie-title">{ui.state.modals.processingModal.movieTitle || 'null'}</div>
            <div data-testid="movie-poster">{ui.state.modals.processingModal.moviePoster || 'null'}</div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestModalComponent />
        </UIProvider>
      );

      const openButton = screen.getByTestId('open-button');
      act(() => {
        openButton.click();
      });

      expect(screen.getByTestId('modal-open').textContent).toBe('true');
      expect(screen.getByTestId('movie-title').textContent).toBe('Test Movie');
      expect(screen.getByTestId('movie-poster').textContent).toBe('/poster.jpg');
    });

    it('should open processing modal without poster', () => {
      const TestModalComponent = () => {
        const ui = useUI();
        return (
          <div>
            <button onClick={() => ui.modals.openProcessingModal('Test Movie')} data-testid="open-button">
              Open
            </button>
            <div data-testid="modal-open">{ui.state.modals.processingModal.isOpen ? 'true' : 'false'}</div>
            <div data-testid="movie-title">{ui.state.modals.processingModal.movieTitle || 'null'}</div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestModalComponent />
        </UIProvider>
      );

      const openButton = screen.getByTestId('open-button');
      act(() => {
        openButton.click();
      });

      expect(screen.getByTestId('modal-open').textContent).toBe('true');
      expect(screen.getByTestId('movie-title').textContent).toBe('Test Movie');
    });

    it('should update processing modal', () => {
      const TestModalComponent = () => {
        const ui = useUI();
        return (
          <div>
            <button onClick={() => ui.modals.openProcessingModal('Test Movie')} data-testid="open-button">
              Open
            </button>
            <button
              onClick={() =>
                ui.modals.updateProcessingModal({
                  steps: [{ id: '1', label: 'Step 1', status: 'completed' }],
                  isComplete: true,
                })
              }
              data-testid="update-button"
            >
              Update
            </button>
            <div data-testid="is-complete">
              {ui.state.modals.processingModal.isComplete ? 'true' : 'false'}
            </div>
            <div data-testid="steps-count">
              {ui.state.modals.processingModal.steps?.length || 0}
            </div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestModalComponent />
        </UIProvider>
      );

      const openButton = screen.getByTestId('open-button');
      act(() => {
        openButton.click();
      });

      const updateButton = screen.getByTestId('update-button');
      act(() => {
        updateButton.click();
      });

      expect(screen.getByTestId('is-complete').textContent).toBe('true');
      expect(screen.getByTestId('steps-count').textContent).toBe('1');
    });

    it('should close processing modal', () => {
      const TestModalComponent = () => {
        const ui = useUI();
        return (
          <div>
            <button onClick={() => ui.modals.openProcessingModal('Test Movie')} data-testid="open-button">
              Open
            </button>
            <button onClick={() => ui.modals.closeProcessingModal()} data-testid="close-button">
              Close
            </button>
            <div data-testid="modal-open">{ui.state.modals.processingModal.isOpen ? 'true' : 'false'}</div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestModalComponent />
        </UIProvider>
      );

      const openButton = screen.getByTestId('open-button');
      act(() => {
        openButton.click();
      });

      expect(screen.getByTestId('modal-open').textContent).toBe('true');

      const closeButton = screen.getByTestId('close-button');
      act(() => {
        closeButton.click();
      });

      expect(screen.getByTestId('modal-open').textContent).toBe('false');
    });
  });

  describe('Torrent Search Modal', () => {
    it('should open torrent search modal', () => {
      const TestModalComponent = () => {
        const ui = useUI();
        return (
          <div>
            <button
              onClick={() => ui.modals.openTorrentSearchModal('Test Movie', 'search query')}
              data-testid="open-button"
            >
              Open
            </button>
            <div data-testid="modal-open">{ui.state.modals.torrentSearchModal.isOpen ? 'true' : 'false'}</div>
            <div data-testid="movie-title">{ui.state.modals.torrentSearchModal.movieTitle || 'null'}</div>
            <div data-testid="search-query">{ui.state.modals.torrentSearchModal.searchQuery || 'null'}</div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestModalComponent />
        </UIProvider>
      );

      const openButton = screen.getByTestId('open-button');
      act(() => {
        openButton.click();
      });

      expect(screen.getByTestId('modal-open').textContent).toBe('true');
      expect(screen.getByTestId('movie-title').textContent).toBe('Test Movie');
      expect(screen.getByTestId('search-query').textContent).toBe('search query');
    });

    it('should open torrent search modal without search query', () => {
      const TestModalComponent = () => {
        const ui = useUI();
        return (
          <div>
            <button onClick={() => ui.modals.openTorrentSearchModal('Test Movie')} data-testid="open-button">
              Open
            </button>
            <div data-testid="modal-open">{ui.state.modals.torrentSearchModal.isOpen ? 'true' : 'false'}</div>
            <div data-testid="movie-title">{ui.state.modals.torrentSearchModal.movieTitle || 'null'}</div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestModalComponent />
        </UIProvider>
      );

      const openButton = screen.getByTestId('open-button');
      act(() => {
        openButton.click();
      });

      expect(screen.getByTestId('modal-open').textContent).toBe('true');
      expect(screen.getByTestId('movie-title').textContent).toBe('Test Movie');
    });

    it('should close torrent search modal', () => {
      const TestModalComponent = () => {
        const ui = useUI();
        return (
          <div>
            <button onClick={() => ui.modals.openTorrentSearchModal('Test Movie')} data-testid="open-button">
              Open
            </button>
            <button onClick={() => ui.modals.closeTorrentSearchModal()} data-testid="close-button">
              Close
            </button>
            <div data-testid="modal-open">{ui.state.modals.torrentSearchModal.isOpen ? 'true' : 'false'}</div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestModalComponent />
        </UIProvider>
      );

      const openButton = screen.getByTestId('open-button');
      act(() => {
        openButton.click();
      });

      expect(screen.getByTestId('modal-open').textContent).toBe('true');

      const closeButton = screen.getByTestId('close-button');
      act(() => {
        closeButton.click();
      });

      expect(screen.getByTestId('modal-open').textContent).toBe('false');
    });
  });

  describe('Blocked Movies Modal', () => {
    it('should open blocked movies modal', () => {
      const TestModalComponent = () => {
        const ui = useUI();
        return (
          <div>
            <button onClick={() => ui.modals.openBlockedMoviesModal()} data-testid="open-button">
              Open
            </button>
            <div data-testid="modal-open">{ui.state.modals.blockedMoviesModal.isOpen ? 'true' : 'false'}</div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestModalComponent />
        </UIProvider>
      );

      const openButton = screen.getByTestId('open-button');
      act(() => {
        openButton.click();
      });

      expect(screen.getByTestId('modal-open').textContent).toBe('true');
    });

    it('should close blocked movies modal', () => {
      const TestModalComponent = () => {
        const ui = useUI();
        return (
          <div>
            <button onClick={() => ui.modals.openBlockedMoviesModal()} data-testid="open-button">
              Open
            </button>
            <button onClick={() => ui.modals.closeBlockedMoviesModal()} data-testid="close-button">
              Close
            </button>
            <div data-testid="modal-open">{ui.state.modals.blockedMoviesModal.isOpen ? 'true' : 'false'}</div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestModalComponent />
        </UIProvider>
      );

      const openButton = screen.getByTestId('open-button');
      act(() => {
        openButton.click();
      });

      expect(screen.getByTestId('modal-open').textContent).toBe('true');

      const closeButton = screen.getByTestId('close-button');
      act(() => {
        closeButton.click();
      });

      expect(screen.getByTestId('modal-open').textContent).toBe('false');
    });
  });

  describe('Lists Management Modal', () => {
    it('should open lists management modal', () => {
      const TestModalComponent = () => {
        const ui = useUI();
        return (
          <div>
            <button
              onClick={() => ui.dispatch({ type: 'OPEN_LISTS_MANAGEMENT_MODAL' })}
              data-testid="open-button"
            >
              Open
            </button>
            <div data-testid="modal-open">{ui.state.modals.listsManagementModal.isOpen ? 'true' : 'false'}</div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestModalComponent />
        </UIProvider>
      );

      const openButton = screen.getByTestId('open-button');
      act(() => {
        openButton.click();
      });

      expect(screen.getByTestId('modal-open').textContent).toBe('true');
    });

    it('should close lists management modal', () => {
      const TestModalComponent = () => {
        const ui = useUI();
        return (
          <div>
            <button
              onClick={() => ui.dispatch({ type: 'OPEN_LISTS_MANAGEMENT_MODAL' })}
              data-testid="open-button"
            >
              Open
            </button>
            <button
              onClick={() => ui.dispatch({ type: 'CLOSE_LISTS_MANAGEMENT_MODAL' })}
              data-testid="close-button"
            >
              Close
            </button>
            <div data-testid="modal-open">{ui.state.modals.listsManagementModal.isOpen ? 'true' : 'false'}</div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestModalComponent />
        </UIProvider>
      );

      const openButton = screen.getByTestId('open-button');
      act(() => {
        openButton.click();
      });

      expect(screen.getByTestId('modal-open').textContent).toBe('true');

      const closeButton = screen.getByTestId('close-button');
      act(() => {
        closeButton.click();
      });

      expect(screen.getByTestId('modal-open').textContent).toBe('false');
    });
  });

  describe('Toast', () => {
    it('should show toast with default duration', () => {
      const TestToastComponent = () => {
        const ui = useUI();
        return (
          <div>
            <button onClick={() => ui.toast.showToast('Test message', 'success')} data-testid="show-button">
              Show Toast
            </button>
            <div data-testid="toast-visible">{ui.state.toasts.length > 0 ? 'true' : 'false'}</div>
            <div data-testid="toast-message">{ui.state.toasts[0]?.message ?? ''}</div>
            <div data-testid="toast-type">{ui.state.toasts[0]?.type ?? ''}</div>
            <div data-testid="toast-duration">{ui.state.toasts[0]?.duration ?? ''}</div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestToastComponent />
        </UIProvider>
      );

      const showButton = screen.getByTestId('show-button');
      act(() => {
        showButton.click();
      });

      expect(screen.getByTestId('toast-visible').textContent).toBe('true');
      expect(screen.getByTestId('toast-message').textContent).toBe('Test message');
      expect(screen.getByTestId('toast-type').textContent).toBe('success');
      expect(screen.getByTestId('toast-duration').textContent).toBe('3000');
    });

    it('should show toast with custom duration', () => {
      const TestToastComponent = () => {
        const ui = useUI();
        return (
          <div>
            <button onClick={() => ui.toast.showToast('Test message', 'error', 5000)} data-testid="show-button">
              Show Toast
            </button>
            <div data-testid="toast-duration">{ui.state.toasts[0]?.duration ?? ''}</div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestToastComponent />
        </UIProvider>
      );

      const showButton = screen.getByTestId('show-button');
      act(() => {
        showButton.click();
      });

      expect(screen.getByTestId('toast-duration').textContent).toBe('5000');
    });

    it('should show toast with different types', () => {
      const types: Array<'success' | 'error' | 'info' | 'warning'> = ['success', 'error', 'info', 'warning'];

      types.forEach((type) => {
        const TestToastComponent = () => {
          const ui = useUI();
          return (
            <div>
              <button onClick={() => ui.toast.showToast('Test message', type)} data-testid={`show-${type}`}>
                Show {type}
              </button>
              <div data-testid={`toast-type-${type}`}>{ui.state.toasts[0]?.type ?? ''}</div>
            </div>
          );
        };

        const { unmount } = render(
          <UIProvider>
            <TestToastComponent />
          </UIProvider>
        );

        const showButton = screen.getByTestId(`show-${type}`);
        act(() => {
          showButton.click();
        });

        expect(screen.getByTestId(`toast-type-${type}`).textContent).toBe(type);
        unmount();
      });
    });

    it('should hide toast', () => {
      const TestToastComponent = () => {
        const ui = useUI();
        const lastIdRef = React.useRef<string | null>(null);
        return (
          <div>
            <button
              onClick={() => { lastIdRef.current = ui.toast.showToast('Test message', 'info'); }}
              data-testid="show-button"
            >
              Show
            </button>
            <button
              onClick={() => { if (lastIdRef.current) ui.toast.hideToast(lastIdRef.current); }}
              data-testid="hide-button"
            >
              Hide
            </button>
            <div data-testid="toast-visible">{ui.state.toasts.length > 0 ? 'true' : 'false'}</div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestToastComponent />
        </UIProvider>
      );

      const showButton = screen.getByTestId('show-button');
      act(() => {
        showButton.click();
      });

      expect(screen.getByTestId('toast-visible').textContent).toBe('true');

      const hideButton = screen.getByTestId('hide-button');
      act(() => {
        hideButton.click();
      });

      expect(screen.getByTestId('toast-visible').textContent).toBe('false');
    });
  });

  describe('Loading States', () => {
    it('should set global loading state', () => {
      const TestLoadingComponent = () => {
        const ui = useUI();
        return (
          <div>
            <button onClick={() => ui.loading.setGlobalLoading(true)} data-testid="set-loading-button">
              Set Loading
            </button>
            <button onClick={() => ui.loading.setGlobalLoading(false)} data-testid="clear-loading-button">
              Clear Loading
            </button>
            <div data-testid="global-loading">{ui.state.loading.global ? 'true' : 'false'}</div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestLoadingComponent />
        </UIProvider>
      );

      const setLoadingButton = screen.getByTestId('set-loading-button');
      act(() => {
        setLoadingButton.click();
      });

      expect(screen.getByTestId('global-loading').textContent).toBe('true');

      const clearLoadingButton = screen.getByTestId('clear-loading-button');
      act(() => {
        clearLoadingButton.click();
      });

      expect(screen.getByTestId('global-loading').textContent).toBe('false');
    });

    it('should set operation loading state', () => {
      const TestLoadingComponent = () => {
        const ui = useUI();
        return (
          <div>
            <button onClick={() => ui.loading.setOperationLoading('fetch', true)} data-testid="set-loading-button">
              Set Loading
            </button>
            <button onClick={() => ui.loading.setOperationLoading('fetch', false)} data-testid="clear-loading-button">
              Clear Loading
            </button>
            <div data-testid="operation-loading">{ui.loading.isOperationLoading('fetch') ? 'true' : 'false'}</div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestLoadingComponent />
        </UIProvider>
      );

      const setLoadingButton = screen.getByTestId('set-loading-button');
      act(() => {
        setLoadingButton.click();
      });

      expect(screen.getByTestId('operation-loading').textContent).toBe('true');

      const clearLoadingButton = screen.getByTestId('clear-loading-button');
      act(() => {
        clearLoadingButton.click();
      });

      expect(screen.getByTestId('operation-loading').textContent).toBe('false');
    });

    it('should handle multiple operation loading states', () => {
      const TestLoadingComponent = () => {
        const ui = useUI();
        return (
          <div>
            <button
              onClick={() => {
                ui.loading.setOperationLoading('fetch', true);
                ui.loading.setOperationLoading('save', true);
              }}
              data-testid="set-loading-button"
            >
              Set Loading
            </button>
            <div data-testid="fetch-loading">{ui.loading.isOperationLoading('fetch') ? 'true' : 'false'}</div>
            <div data-testid="save-loading">{ui.loading.isOperationLoading('save') ? 'true' : 'false'}</div>
            <div data-testid="other-loading">{ui.loading.isOperationLoading('other') ? 'true' : 'false'}</div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestLoadingComponent />
        </UIProvider>
      );

      const setLoadingButton = screen.getByTestId('set-loading-button');
      act(() => {
        setLoadingButton.click();
      });

      expect(screen.getByTestId('fetch-loading').textContent).toBe('true');
      expect(screen.getByTestId('save-loading').textContent).toBe('true');
      expect(screen.getByTestId('other-loading').textContent).toBe('false');
    });
  });

  describe('Direct Dispatch', () => {
    it('should allow direct dispatch of actions', () => {
      const TestDispatchComponent = () => {
        const ui = useUI();
        return (
          <div>
            <button
              onClick={() => ui.dispatch({ type: 'SHOW_TOAST', payload: { id: 'direct-toast-1', message: 'Direct dispatch', type: 'info' } })}
              data-testid="dispatch-button"
            >
              Dispatch
            </button>
            <div data-testid="toast-message">{ui.state.toasts[0]?.message ?? ''}</div>
            <div data-testid="toast-visible">{ui.state.toasts.length > 0 ? 'true' : 'false'}</div>
          </div>
        );
      };

      render(
        <UIProvider>
          <TestDispatchComponent />
        </UIProvider>
      );

      const dispatchButton = screen.getByTestId('dispatch-button');
      act(() => {
        dispatchButton.click();
      });

      expect(screen.getByTestId('toast-message').textContent).toBe('Direct dispatch');
      expect(screen.getByTestId('toast-visible').textContent).toBe('true');
    });
  });
});


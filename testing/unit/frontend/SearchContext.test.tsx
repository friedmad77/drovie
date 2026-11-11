import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { SearchProvider, useSearch } from '../../../src/shared/contexts/SearchContext';
import { useSettings } from '../../../src/shared/contexts/SettingsContext';

// Mock dependencies
vi.mock('../../../src/shared/contexts/SettingsContext', () => ({
  useSettings: vi.fn(),
}));

// Test component
const TestComponent = () => {
  const search = useSearch();
  return (
    <div>
      <div data-testid="tv-shows-enabled">{search.isTVShowsEnabled ? 'true' : 'false'}</div>
      <div data-testid="has-clear-ref">{search.clearSearchRef ? 'true' : 'false'}</div>
    </div>
  );
};

// Component to test clearSearchRef functionality
const TestClearSearchComponent = () => {
  const search = useSearch();
  const [cleared, setCleared] = React.useState(false);

  React.useEffect(() => {
    // Set up the clear function
    search.clearSearchRef.current = () => {
      setCleared(true);
    };
  }, [search]);

  const handleClear = () => {
    search.clearSearchRef.current();
  };

  return (
    <div>
      <div data-testid="cleared">{cleared ? 'true' : 'false'}</div>
      <button onClick={handleClear} data-testid="clear-button">
        Clear
      </button>
    </div>
  );
};

describe('SearchContext', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (useSettings as ReturnType<typeof vi.fn>).mockReturnValue({
      isTVShowsEnabled: true,
    });
  });

  describe('Initialization', () => {
    it('should provide search context', () => {
      render(
        <SearchProvider>
          <TestComponent />
        </SearchProvider>
      );

      expect(screen.getByTestId('tv-shows-enabled')).toBeTruthy();
      expect(screen.getByTestId('has-clear-ref')).toBeTruthy();
    });

    it('should provide isTVShowsEnabled from settings', () => {
      (useSettings as ReturnType<typeof vi.fn>).mockReturnValue({
        isTVShowsEnabled: true,
      });

      render(
        <SearchProvider>
          <TestComponent />
        </SearchProvider>
      );

      expect(screen.getByTestId('tv-shows-enabled').textContent).toBe('true');
    });

    it('should provide isTVShowsEnabled as false when disabled in settings', () => {
      (useSettings as ReturnType<typeof vi.fn>).mockReturnValue({
        isTVShowsEnabled: false,
      });

      render(
        <SearchProvider>
          <TestComponent />
        </SearchProvider>
      );

      expect(screen.getByTestId('tv-shows-enabled').textContent).toBe('false');
    });

    it('should provide clearSearchRef', () => {
      render(
        <SearchProvider>
          <TestComponent />
        </SearchProvider>
      );

      expect(screen.getByTestId('has-clear-ref').textContent).toBe('true');
    });

    it('should throw error when useSearch is called outside provider', () => {
      // Suppress console.error for this test
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      const TestOutsideProvider = () => {
        try {
          useSearch();
          return <div data-testid="no-error">No error</div>;
        } catch (err) {
          return <div data-testid="error">{(err as Error).message}</div>;
        }
      };

      render(<TestOutsideProvider />);

      expect(screen.getByTestId('error').textContent).toBe(
        'useSearch must be used within a SearchProvider'
      );

      consoleSpy.mockRestore();
    });
  });

  describe('clearSearchRef Functionality', () => {
    it('should allow setting and calling clearSearchRef', async () => {
      render(
        <SearchProvider>
          <TestClearSearchComponent />
        </SearchProvider>
      );

      expect(screen.getByTestId('cleared').textContent).toBe('false');

      // Wait for useEffect to set up the function
      await waitFor(() => {
        expect(screen.getByTestId('clear-button')).toBeTruthy();
      });

      const clearButton = screen.getByTestId('clear-button');
      act(() => {
        clearButton.click();
      });

      await waitFor(() => {
        expect(screen.getByTestId('cleared').textContent).toBe('true');
      });
    });

    it('should have default no-op function in clearSearchRef', () => {
      const TestDefaultComponent = () => {
        const search = useSearch();
        const [result, setResult] = React.useState('not-called');

        React.useEffect(() => {
          // Call the default function - should not throw
          try {
            search.clearSearchRef.current();
            setResult('called-successfully');
          } catch {
            setResult('error');
          }
        }, [search]);

        return <div data-testid="result">{result}</div>;
      };

      render(
        <SearchProvider>
          <TestDefaultComponent />
        </SearchProvider>
      );

      expect(screen.getByTestId('result').textContent).toBe('called-successfully');
    });

    it('should allow multiple components to share clearSearchRef', async () => {
      const ComponentA = () => {
        const search = useSearch();
        const [cleared, setCleared] = React.useState(false);

        React.useEffect(() => {
          search.clearSearchRef.current = () => {
            setCleared(true);
          };
        }, [search]);

        return <div data-testid="component-a">{cleared ? 'cleared' : 'not-cleared'}</div>;
      };

      const ComponentB = () => {
        const search = useSearch();
        const handleClear = () => {
          search.clearSearchRef.current();
        };

        return (
          <button onClick={handleClear} data-testid="clear-button-b">
            Clear from B
          </button>
        );
      };

      render(
        <SearchProvider>
          <ComponentA />
          <ComponentB />
        </SearchProvider>
      );

      expect(screen.getByTestId('component-a').textContent).toBe('not-cleared');

      // Wait for ComponentA to set up the function
      await waitFor(() => {
        expect(screen.getByTestId('component-a')).toBeTruthy();
      });

      const clearButton = screen.getByTestId('clear-button-b');
      clearButton.click();

      await waitFor(() => {
        expect(screen.getByTestId('component-a').textContent).toBe('cleared');
      });
    });

    it('should allow updating clearSearchRef function', async () => {
      const TestUpdateComponent = () => {
        const search = useSearch();
        const [count, setCount] = React.useState(0);

        React.useEffect(() => {
          // Set initial function
          search.clearSearchRef.current = () => {
            setCount(1);
          };
        }, [search]);

        const handleUpdate = () => {
          // Update function
          search.clearSearchRef.current = () => {
            setCount(2);
          };
        };

        const handleClear = () => {
          search.clearSearchRef.current();
        };

        return (
          <div>
            <div data-testid="count">{count}</div>
            <button onClick={handleUpdate} data-testid="update-button">
              Update
            </button>
            <button onClick={handleClear} data-testid="clear-button">
              Clear
            </button>
          </div>
        );
      };

      render(
        <SearchProvider>
          <TestUpdateComponent />
        </SearchProvider>
      );

      expect(screen.getByTestId('count').textContent).toBe('0');

      // First call should use initial function
      const clearButton = screen.getByTestId('clear-button');
      act(() => {
        clearButton.click();
      });

      await waitFor(() => {
        expect(screen.getByTestId('count').textContent).toBe('1');
      });

      // Update the function
      const updateButton = screen.getByTestId('update-button');
      act(() => {
        updateButton.click();
      });

      // Second call should use updated function
      act(() => {
        clearButton.click();
      });

      await waitFor(() => {
        expect(screen.getByTestId('count').textContent).toBe('2');
      });
    });
  });

  describe('Settings Integration', () => {
    it('should update isTVShowsEnabled when settings change', () => {
      const { rerender } = render(
        <SearchProvider>
          <TestComponent />
        </SearchProvider>
      );

      expect(screen.getByTestId('tv-shows-enabled').textContent).toBe('true');

      // Update settings
      (useSettings as ReturnType<typeof vi.fn>).mockReturnValue({
        isTVShowsEnabled: false,
      });

      rerender(
        <SearchProvider>
          <TestComponent />
        </SearchProvider>
      );

      expect(screen.getByTestId('tv-shows-enabled').textContent).toBe('false');
    });
  });
});


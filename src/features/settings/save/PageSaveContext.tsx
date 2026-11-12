import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

/**
 * Some settings pages edit state that is not a row in `settings`, such as the
 * home shelf order, which saves through its own endpoint. Those pages register
 * here so the page's single Save/Discard bar covers them too.
 */
export interface PendingSaveHandlers {
  save: () => Promise<void>;
  discard: () => void;
}

interface Registration {
  dirty: boolean;
  handlers: React.MutableRefObject<PendingSaveHandlers>;
}

interface PageSaveContextValue {
  setPending: (id: string, registration: Registration | null) => void;
}

const PageSaveContext = createContext<PageSaveContextValue | null>(null);

/** Owns the registrations; the settings page reads them to drive the bar. */
export function usePageSaveRegistry() {
  const [registrations, setRegistrations] = useState<Record<string, Registration>>({});

  const setPending = useCallback((id: string, registration: Registration | null) => {
    setRegistrations(prev => {
      if (!registration) {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      }
      if (prev[id]?.dirty === registration.dirty && prev[id]?.handlers === registration.handlers) return prev;
      return { ...prev, [id]: registration };
    });
  }, []);

  const dirtyIds = useMemo(
    () => Object.keys(registrations).filter(id => registrations[id].dirty),
    [registrations]
  );

  const saveAll = useCallback(async () => {
    for (const id of dirtyIds) {
      await registrations[id].handlers.current.save();
    }
  }, [dirtyIds, registrations]);

  const discardAll = useCallback(() => {
    for (const id of dirtyIds) registrations[id].handlers.current.discard();
  }, [dirtyIds, registrations]);

  const value = useMemo(() => ({ setPending }), [setPending]);

  return { value, dirtyIds, saveAll, discardAll };
}

export const PageSaveProvider: React.FC<{ value: PageSaveContextValue; children: React.ReactNode }> = ({ value, children }) => (
  <PageSaveContext.Provider value={value}>{children}</PageSaveContext.Provider>
);

/**
 * Register unsaved non-setting state with the page's Save bar. `save` and
 * `discard` may change every render; only `dirty` triggers an update.
 */
export function usePendingSave(id: string, dirty: boolean, handlers: PendingSaveHandlers): void {
  const ctx = useContext(PageSaveContext);
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    ctx?.setPending(id, { dirty, handlers: ref });
  }, [ctx, id, dirty]);

  useEffect(() => () => ctx?.setPending(id, null), [ctx, id]);
}

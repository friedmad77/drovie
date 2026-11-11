import React, { ReactElement } from 'react';
import { render, RenderOptions } from '@testing-library/react';
import { UIProvider } from '../../../src/shared/contexts/UIContext';

function AllProviders({ children }: { children: React.ReactNode }) {
  return <UIProvider>{children}</UIProvider>;
}

export function renderWithProviders(
  ui: ReactElement,
  options?: Omit<RenderOptions, 'wrapper'>
) {
  return render(ui, { wrapper: AllProviders, ...options });
}

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../../../src/features/authentication/components/LoginPosters', () => ({ default: () => null }));

import { Login } from '../../../src/features/authentication/components/Login';
import { readSetupCode, clearSetupCode } from '../../../src/features/setup/setupCode';

describe('Login setup code (PLX-396)', () => {
  beforeEach(() => clearSetupCode());

  const renderLogin = (setupCodeRequired: boolean) =>
    render(
      <MemoryRouter>
        <Login onLogin={vi.fn()} setupCodeRequired={setupCodeRequired} />
      </MemoryRouter>
    );

  it('asks for the code on a fresh install and keeps it across the Plex redirect', () => {
    renderLogin(true);
    fireEvent.change(screen.getByLabelText('Setup code'), { target: { value: ' abcd-efgh ' } });
    expect(readSetupCode()).toBe('abcd-efgh');
  });

  it('shows no code field once the server has an owner', () => {
    renderLogin(false);
    expect(screen.queryByLabelText('Setup code')).toBeNull();
  });
});

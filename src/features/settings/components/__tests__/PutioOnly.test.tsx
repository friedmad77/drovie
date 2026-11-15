import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PutioOnly } from '../PutioOnly';

const field = <input aria-label="Minimum size" />;

describe('PutioOnly', () => {
  it('disables Jackett-only settings when nothing downloads with put.io, and says why', () => {
    render(<PutioOnly providers={{ movies: 'radarr', tv: 'sonarr' }}>{field}</PutioOnly>);
    expect(screen.getByRole('note')).toHaveTextContent('Neither movies nor TV download with put.io');
    expect(screen.getByLabelText('Minimum size')).toBeDisabled();
  });

  it('keeps them editable and names what uses them when put.io downloads something', () => {
    render(<PutioOnly providers={{ movies: 'radarr', tv: 'putio' }}>{field}</PutioOnly>);
    expect(screen.getByRole('note')).toHaveTextContent('Used with put.io (search with Jackett), which downloads TV.');
    expect(screen.getByLabelText('Minimum size')).toBeEnabled();
  });
});

import React, { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act, renderHook } from '@testing-library/react';
import { getDirtyKeys } from '../dirtyKeys';
import { PageSaveProvider, usePageSaveRegistry, usePendingSave } from '../PageSaveContext';
import { SettingsSaveBar } from '../../components/SettingsSaveBar';

vi.mock('../../../../shared/hooks/useSidebarLayout', () => ({ useSidebarLayout: () => ({ leftOffset: 0 }) }));
vi.mock('../../../../shared/hooks/useViewportDetection', () => ({ useViewportDetection: () => ({ isDesktop: true }) }));

describe('getDirtyKeys', () => {
  const saved = { a: '1', b: 'x', c: '' };

  it('returns only keys whose value changed', () => {
    expect(getDirtyKeys({ a: '1', b: 'y', c: '' }, saved)).toEqual(['b']);
  });

  it('ignores keys that are not stored settings', () => {
    expect(getDirtyKeys({ a: '1', b: 'x', c: '', made_up: 'z' }, saved)).toEqual([]);
  });

  it('ignores the keep-existing marker and excluded keys', () => {
    expect(getDirtyKeys({ a: '__keep_existing__', b: 'y', c: '' }, saved, k => k === 'b')).toEqual([]);
  });
});

describe('SettingsSaveBar', () => {
  it('is hidden with nothing to save', () => {
    const { container } = render(<SettingsSaveBar count={0} otherPages={[]} saving={false} onSave={vi.fn()} onDiscard={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('counts changes, names other pages, and offers Save and Discard', () => {
    const onSave = vi.fn();
    const onDiscard = vi.fn();
    render(<SettingsSaveBar count={3} otherPages={['Email']} saving={false} onSave={onSave} onDiscard={onDiscard} />);
    expect(screen.getByText('3 unsaved changes, including Email.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onSave).toHaveBeenCalledOnce();
    expect(onDiscard).toHaveBeenCalledOnce();
  });
});

describe('usePendingSave', () => {
  it('reports non-setting edits to the page and saves or discards them', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => usePageSaveRegistry());

    const Editor: React.FC = () => {
      const [value, setValue] = useState('a');
      usePendingSave('editor', value !== 'a', { save, discard: () => setValue('a') });
      return <button onClick={() => setValue('b')}>{value}</button>;
    };

    render(<PageSaveProvider value={result.current.value}><Editor /></PageSaveProvider>);
    expect(result.current.dirtyIds).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'a' }));
    expect(result.current.dirtyIds).toEqual(['editor']);

    await act(() => result.current.saveAll());
    expect(save).toHaveBeenCalledOnce();

    act(() => result.current.discardAll());
    expect(screen.getByRole('button', { name: 'a' })).toBeInTheDocument();
    expect(result.current.dirtyIds).toEqual([]);
  });
});

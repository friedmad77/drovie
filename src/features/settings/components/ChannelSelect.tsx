import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, ExternalLink } from '../../../shared/components/ui/icons';
import type { ChannelLatest, ReleaseChannelName } from '../../../shared/utils/apiTypes';
import { CHANNELS, describeChannelLatest, notesLabel } from '../utils/updates';

type Channel = (typeof CHANNELS)[number];

interface ChannelSelectProps {
  /** The channel this server follows, or null for a dev build that follows none. */
  selected: ReleaseChannelName | null;
  /** The channel the running image was cut for, to mark "running now". */
  running: string;
  /** Newest build per channel (PLX-390), from the last check. */
  latest?: Record<ReleaseChannelName, ChannelLatest | null>;
  disabled?: boolean;
  /** A different channel was picked. The caller confirms before saving. */
  onChoose: (channel: ReleaseChannelName) => void;
}

/**
 * The release channel picker: one row showing the followed channel, which
 * opens to the full list. Each option's notes link sits beside its choice
 * button, never inside it, so reading a channel's notes doesn't pick it.
 * That is also why this is a radio group behind a disclosure rather than a
 * listbox: listbox options can't hold a link.
 */
export const ChannelSelect: React.FC<ChannelSelectProps> = ({ selected, running, latest, disabled, onChoose }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const panelId = useId();
  const current = CHANNELS.find((c) => c.id === selected) ?? null;

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };

  // Opening moves focus to the followed channel, so arrows start from there.
  useEffect(() => {
    if (!open) return;
    const i = Math.max(0, CHANNELS.findIndex((c) => c.id === selected));
    optionRefs.current[i]?.focus();
  }, [open, selected]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    return () => document.removeEventListener('mousedown', onPointer);
  }, [open]);

  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);

  const choose = (c: Channel) => {
    close(true);
    if (c.id !== selected) onChoose(c.id);
  };

  const onPanelKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const at = optionRefs.current.findIndex((el) => el === document.activeElement);
    const step = e.key === 'ArrowDown' ? 1 : -1;
    const next = at < 0 ? 0 : (at + step + CHANNELS.length) % CHANNELS.length;
    optionRefs.current[next]?.focus();
  };

  const currentUrl = selected ? latest?.[selected]?.url : undefined;

  return (
    <div ref={rootRef} className="space-y-2">
      {/* The closed row matches an open option: summary on the left, the
          notes link on the right outside the button so following it doesn't
          open the list. No accent border here: there is nothing to tell it
          apart from until the list is open. */}
      <div
        className={`rounded-md border border-white/10 flex items-stretch transition-colors hover:bg-white/5 ${disabled ? 'opacity-60' : ''}`}
      >
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={`Release channel: ${current?.name ?? 'none chosen'}`}
          disabled={disabled}
          onClick={() => setOpen((v) => !v)}
          onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true); } }}
          data-testid="channel-select"
          className="flex-1 min-w-0 text-left px-4 py-3 focus:outline-none focus-visible:bg-white/10 rounded-l-md"
        >
          {current ? (
            <ChannelSummary channel={current} selected running={running} latest={latest?.[current.id]} />
          ) : (
            <span className="text-sm text-gray-300">Choose a channel</span>
          )}
        </button>
        {currentUrl && (
          <NotesLink url={currentUrl} version={latest?.[selected!]?.version} channelName={current?.name ?? ''} className="pl-2 self-center" />
        )}
        {/* Pointer convenience only: the button carries the state for keyboards and screen readers. */}
        <span
          aria-hidden="true"
          onClick={() => { if (!disabled) setOpen((v) => !v); }}
          className={`flex items-center px-4 ${disabled ? '' : 'cursor-pointer'}`}
        >
          <ChevronDown className={`h-5 w-5 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
      </div>

      {open && (
        <div
          id={panelId}
          role="radiogroup"
          aria-label="Release channel"
          onKeyDown={onPanelKey}
          className="rounded-md border border-white/10 divide-y divide-white/5 overflow-hidden"
        >
          {CHANNELS.map((c, i) => {
            const isSelected = c.id === selected;
            const info = latest?.[c.id];
            return (
              <div key={c.id} className={`flex items-stretch ${isSelected ? 'bg-plex-orange/10' : ''}`}>
                <button
                  ref={(el) => { optionRefs.current[i] = el; }}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => choose(c)}
                  className="flex-1 min-w-0 text-left px-4 py-3 hover:bg-white/5 focus:outline-none focus-visible:bg-white/10 transition-colors"
                >
                  <ChannelSummary channel={c} selected={isSelected} running={running} latest={info} testId={`channel-latest-${c.id}`} />
                </button>
                {info?.url && (
                  <NotesLink url={info.url} version={info.version} channelName={c.name} className="px-4 self-center" />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

ChannelSelect.displayName = 'ChannelSelect';

/** One channel's text, shared by the closed row and the open list so they match. */
const ChannelSummary: React.FC<{
  channel: Channel;
  selected: boolean;
  running: string;
  latest?: ChannelLatest | null;
  testId?: string;
}> = ({ channel: c, selected, running, latest, testId }) => {
  const newest = describeChannelLatest(latest);
  return (
    <>
      <span className="flex items-center gap-2 text-sm font-medium text-white">
        <span aria-hidden="true" className={`h-3 w-3 rounded-full border flex-shrink-0 ${selected ? 'border-plex-orange bg-plex-orange' : 'border-gray-500'}`} />
        {c.name}
        {running === c.id && <span className="text-xs font-normal text-gray-500">running now</span>}
      </span>
      <span className="block text-xs text-gray-400 mt-1 ml-5">{c.detail}</span>
      {newest && (
        <span className="block text-xs text-gray-500 mt-1 ml-5" data-testid={testId}>
          Newest: <span className="font-mono text-gray-300">{newest}</span>
        </span>
      )}
      {c.warning && <span className="block text-xs text-yellow-300 mt-1 ml-5">{c.warning}</span>}
    </>
  );
};

ChannelSummary.displayName = 'ChannelSummary';

const NotesLink: React.FC<{ url: string; version?: string; channelName: string; className?: string }> = ({ url, version, channelName, className = '' }) => (
  <a
    href={url}
    target="_blank"
    rel="noopener noreferrer"
    aria-label={`${notesLabel(version)} for ${channelName} (opens GitHub)`}
    className={`inline-flex items-center gap-1 text-xs text-plex-orange hover:underline whitespace-nowrap ${className}`}
  >
    {notesLabel(version)}
    <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
  </a>
);

NotesLink.displayName = 'NotesLink';

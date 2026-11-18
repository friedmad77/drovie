import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '../../../shared/components/ui/Button';
import { Toggle } from '../../../shared/components/ui/Toggle';
import { ConfirmationModal } from '../../../shared/components/modals/ConfirmationModal';
import { apiClient } from '../../../shared/utils/apiClient';
import { publishUpdates } from '../../../shared/hooks/useUpdateNotice';
import type { ReleaseChannelName, UpdatesOverview } from '../../../shared/utils/apiTypes';
import { formatRelativeRun } from '../utils/formatRun';
import {
  CHANNELS,
  channelName,
  composeCommands,
  describeBuild,
  describeChannelLatest,
  isCommitChannel,
  pendingSwitch,
  pinForRunningBuild,
  PULL_COMMAND,
  updateState,
} from '../utils/updates';

interface UpdatesSettingsProps {
  formData: Record<string, string>;
  onSettingChange: (key: string, value: string) => void;
}

type Pending =
  | { kind: 'channel'; channel: ReleaseChannelName }
  | { kind: 'pin'; pin: string }
  | { kind: 'unpin' };

const card = 'p-6 bg-plex-dark border border-plex-gray-light rounded-lg';

/**
 * System › Updates (PLX-367, PLX-371). Shows whether a newer Drovie is on this
 * server's channel, and stores which channel or exact version it should run.
 * Storing is all the app does: production's deploy job applies the choice, a
 * self-hoster runs the commands shown here. The check switch goes through the
 * page's save bar; the channel and pin save on confirm, because each one is a
 * deploy.
 */
export const UpdatesSettings: React.FC<UpdatesSettingsProps> = ({ formData, onSettingChange }) => {
  const [data, setData] = useState<UpdatesOverview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [selectedPin, setSelectedPin] = useState('');
  const [showNotes, setShowNotes] = useState(false);

  const load = useCallback(() => {
    apiClient.getUpdates()
      .then((d) => { setData(d); publishUpdates(d); setLoadError(null); })
      .catch((err) => setLoadError(err instanceof Error ? err.message : 'Could not load update settings'));
  }, []);

  useEffect(() => { load(); }, [load]);

  const checkNow = async () => {
    setChecking(true);
    try {
      const fresh = await apiClient.checkForUpdates();
      setData(fresh);
      publishUpdates(fresh);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'The check failed');
    } finally {
      setChecking(false);
    }
  };

  const confirm = async () => {
    if (!data || !pending) return;
    setSaving(true);
    setSaveError(null);
    const next = {
      channel: pending.kind === 'channel' ? pending.channel : data.desired.channel,
      pin: pending.kind === 'pin' ? pending.pin : pending.kind === 'unpin' ? null : data.desired.pin,
    };
    try {
      const saved = await apiClient.saveDesiredVersion(next);
      setData(saved);
      publishUpdates(saved);
      setPending(null);
      setSelectedPin('');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const checkEnabled = (formData['update_check_enabled'] ?? 'true') !== 'false';

  if (!data) {
    return (
      <div className={card}>
        <p className="text-sm text-gray-400">{loadError ?? 'Loading…'}</p>
      </div>
    );
  }

  const { current, desired, check, appliedBy } = data;
  const state = updateState(data);
  const switching = pendingSwitch(data);
  const runningPin = pinForRunningBuild(current);
  const pinChoices = (check?.releases ?? []).filter((r) => r.version !== desired.pin);
  const target = desired.target;

  const applyNote = appliedBy === 'deploy'
    ? 'This server’s deploy job reads your choice every 10 minutes, backs up the database, pulls the image and restarts. A version that fails its health checks is rolled back.'
    : appliedBy === 'updater'
      ? 'The updater container applies your choice: it backs up the database, pulls the image and restarts Drovie.'
      : 'Nothing on this server applies the choice by itself. Saving it here records it, and the commands below apply it.';

  const confirmCopy = (() => {
    if (!pending) return { title: '', message: '' };
    const how = appliedBy ? ' It is applied within about 10 minutes.' : ' Run the commands on this page to apply it.';
    if (pending.kind === 'channel') {
      const pinned = desired.pin ? ` This server stays on ${desired.pin} until you unpin it.` : '';
      const warning = CHANNELS.find((c) => c.id === pending.channel)?.warning;
      return {
        title: `Switch to ${channelName(pending.channel)}?`,
        message: `This server will follow the ${channelName(pending.channel).toLowerCase()} channel.${warning ? ` ${warning}` : ''}${pinned}${desired.pin ? '' : how} Moving to an older channel can be refused: the database won’t run a version older than its newest migration.`,
      };
    }
    if (pending.kind === 'pin') {
      return {
        title: `Pin to ${pending.pin}?`,
        message: `This server will stay on ${pending.pin} and stop following ${channelName(desired.effectiveChannel).toLowerCase()} until you unpin it.${how}`,
      };
    }
    return {
      title: 'Unpin?',
      message: `This server will follow the ${channelName(desired.effectiveChannel).toLowerCase()} channel again, which may move it to a newer version.${how}`,
    };
  })();

  return (
    <div className="space-y-6" id="updates">
      {/* What is running, and whether something newer exists */}
      <div className={`${card} space-y-4`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-white">This server</h3>
            <p className="text-sm text-gray-300 mt-1">
              Drovie <span className="font-mono">{describeBuild(current)}</span>
              <span className="text-gray-500"> · {channelName(current.channel)}</span>
            </p>
          </div>
          <StatusPill state={state.kind} />
        </div>

        {state.kind === 'available' && check?.latest && (
          <div className="rounded-md border border-plex-orange/30 bg-plex-orange/5 p-4 space-y-2" data-testid="update-available">
            <p className="text-sm text-white font-medium">
              {state.latest} {isCommitChannel(check.latest.version) ? '' : 'is available'}
            </p>
            {check.latest.notes && (
              <>
                <button type="button" className="text-xs text-plex-orange hover:underline" onClick={() => setShowNotes((v) => !v)}>
                  {showNotes ? 'Hide what changed' : 'What changed'}
                </button>
                {showNotes && (
                  <pre className="whitespace-pre-wrap break-words text-xs text-gray-300 font-sans max-h-72 overflow-auto">{check.latest.notes}</pre>
                )}
              </>
            )}
            <a href={check.latest.url} target="_blank" rel="noopener noreferrer" className="block text-xs text-gray-400 hover:text-white">
              View on GitHub →
            </a>
            {!appliedBy && <HowToUpdate switching={switching !== null} />}
          </div>
        )}
        {state.kind === 'error' && <p className="text-sm text-yellow-300">{state.message}</p>}
        {check?.error && state.kind !== 'error' && (
          <p className="text-xs text-yellow-300">The last check failed: {check.error}</p>
        )}
        {state.kind === 'dev' && (
          <p className="text-sm text-gray-400">A development build isn’t published on a channel, so there is nothing to compare it with. Choose a channel below to check one anyway.</p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" size="sm" onClick={checkNow} disabled={checking || !data.checkEnabled}>
            {checking ? 'Checking…' : 'Check now'}
          </Button>
          {check?.checkedAt && <span className="text-xs text-gray-500">Checked {formatRelativeRun(check.checkedAt)}</span>}
        </div>

        <div id="setting-update_check_enabled" className="scroll-mt-28 flex items-center justify-between gap-4 border-t border-white/5 pt-4">
          <div>
            <p className="text-sm font-medium text-white">Check for updates</p>
            <p className="text-xs text-gray-400 mt-1">
              Asks GitHub ({data.repo}) every six hours and tells admins when something newer is out. Sends nothing about this server.
            </p>
          </div>
          <Toggle enabled={checkEnabled} onChange={(v) => onSettingChange('update_check_enabled', v ? 'true' : 'false')} label="" />
        </div>
      </div>

      {/* Channel */}
      <div className={`${card} space-y-4`}>
        <div>
          <h3 className="text-base font-semibold text-white">Release channel</h3>
          <p className="text-sm text-gray-400 mt-1">Which builds this server follows.</p>
        </div>
        <div role="radiogroup" aria-label="Release channel" className="space-y-2">
          {CHANNELS.map((c) => {
            const selected = desired.effectiveChannel === c.id;
            const newest = describeChannelLatest(check?.channels?.[c.id]);
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={saving}
                onClick={() => { if (!selected) setPending({ kind: 'channel', channel: c.id }); }}
                className={`w-full text-left rounded-md border px-4 py-3 transition-colors ${
                  selected ? 'border-plex-orange bg-plex-orange/10' : 'border-white/10 hover:bg-white/5'
                }`}
              >
                <span className="flex items-center gap-2 text-sm font-medium text-white">
                  <span aria-hidden="true" className={`h-3 w-3 rounded-full border ${selected ? 'border-plex-orange bg-plex-orange' : 'border-gray-500'}`} />
                  {c.name}
                  {current.channel === c.id && <span className="text-xs font-normal text-gray-500">running now</span>}
                </span>
                <span className="block text-xs text-gray-400 mt-1 ml-5">{c.detail}</span>
                {newest && (
                  <span className="block text-xs text-gray-500 mt-1 ml-5" data-testid={`channel-latest-${c.id}`}>
                    Newest: <span className="font-mono text-gray-300">{newest}</span>
                  </span>
                )}
                {c.warning && <span className="block text-xs text-yellow-300 mt-1 ml-5">{c.warning}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Pin */}
      <div className={`${card} space-y-4`}>
        <div>
          <h3 className="text-base font-semibold text-white">Version pin</h3>
          <p className="text-sm text-gray-400 mt-1">Stay on one exact version instead of following the channel.</p>
        </div>
        {desired.pin ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-white">Pinned to <span className="font-mono">{desired.pin}</span></p>
            <Button variant="secondary" size="sm" disabled={saving} onClick={() => setPending({ kind: 'unpin' })}>Unpin</Button>
          </div>
        ) : (
          <div className="space-y-3">
            {runningPin && (
              <Button variant="secondary" size="sm" disabled={saving} onClick={() => setPending({ kind: 'pin', pin: runningPin })}>
                Pin to the version running now ({runningPin})
              </Button>
            )}
          </div>
        )}
        {pinChoices.length > 0 && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="block text-sm text-gray-300">
              <span className="block mb-1">Or choose a release</span>
              <select
                value={selectedPin}
                onChange={(e) => setSelectedPin(e.target.value)}
                className="bg-plex-gray border border-plex-gray-light rounded-md px-3 py-2 text-sm text-white"
              >
                <option value="">Choose…</option>
                {pinChoices.map((r) => (
                  <option key={r.version} value={r.version} disabled={r.older === true}>
                    {r.version}{r.prerelease ? ' (beta)' : ''}{r.older ? ' (older than this server)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <Button size="sm" disabled={!selectedPin || saving} onClick={() => setPending({ kind: 'pin', pin: selectedPin })}>Pin release</Button>
          </div>
        )}
        <p className="text-xs text-gray-500">
          Older versions can’t be chosen: the database refuses a version older than its newest migration.
        </p>
      </div>

      {/* Applying it */}
      <div className={`${card} space-y-3`}>
        <h3 className="text-base font-semibold text-white">Applying changes</h3>
        {switching && (
          <p className="text-sm text-plex-orange" data-testid="pending-switch">
            Waiting to move to {switching === desired.pin ? switching : channelName(switching)}.
          </p>
        )}
        <p className="text-sm text-gray-400">{applyNote}</p>
        {!appliedBy && target && (
          <pre className="bg-black/40 rounded-md p-3 text-xs text-gray-200 overflow-x-auto" data-testid="compose-commands">{composeCommands(target)}</pre>
        )}
        {!appliedBy && (
          <p className="text-xs text-gray-500">
            To update automatically, run Watchtower or a scheduled <code>docker compose pull &amp;&amp; docker compose up -d</code> beside Drovie. Drovie never gets access to Docker itself.
          </p>
        )}
      </div>

      {saveError && <p className="text-sm text-red-400" role="alert">{saveError}</p>}

      <ConfirmationModal
        isOpen={pending !== null}
        onClose={() => { if (!saving) { setPending(null); setSaveError(null); } }}
        onConfirm={confirm}
        title={confirmCopy.title}
        message={confirmCopy.message}
        confirmText={pending?.kind === 'unpin' ? 'Unpin' : pending?.kind === 'pin' ? 'Pin' : 'Switch'}
        type="warning"
        isLoading={saving}
      />
    </div>
  );
};

/** The upgrade guide, which also covers the pre-migration backup and rolling back. */
const UPGRADE_GUIDE_URL = 'https://github.com/friedmad77/drovie/blob/main/docs/self-hosting/upgrading.md';

/**
 * PLX-388: how a self-hoster installs the update the box above announces.
 * Shown only when nothing on the server applies updates by itself; on a server
 * with a deploy job or the updater, it happens without them. When the saved
 * channel or pin differs from what is running, a pull alone would fetch the
 * old tag again, so it points at the DROVIE_VERSION step below instead.
 */
const HowToUpdate: React.FC<{ switching: boolean }> = ({ switching }) => {
  const [copied, setCopied] = useState(false);
  const [showOthers, setShowOthers] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(PULL_COMMAND);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard (plain http, or permission refused): the command is on screen to select.
    }
  };

  return (
    <div className="border-t border-plex-orange/20 pt-3 mt-1 space-y-2" data-testid="how-to-update">
      <p className="text-sm font-medium text-white">How to update</p>
      {switching ? (
        <p className="text-xs text-gray-300">
          Set <code>DROVIE_VERSION</code> in <code>.env</code> as shown under Applying changes below, then pull and restart.
        </p>
      ) : (
        <p className="text-xs text-gray-300">In the folder with <code>docker-compose.yml</code>, run:</p>
      )}
      <div className="flex items-stretch gap-2">
        <code className="flex-1 min-w-0 bg-black/40 rounded-md px-3 py-2 text-xs text-gray-200 overflow-x-auto whitespace-nowrap">{PULL_COMMAND}</code>
        <Button variant="secondary" size="sm" onClick={copy} aria-label="Copy update command">
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <p className="text-xs text-gray-400">
        Drovie backs up the database before it runs any new migrations, and refuses to start rather than half-upgrade.
        If <code>.env</code> pins <code>DROVIE_VERSION</code> to an exact version, change it first or the pull fetches the same one.
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <a href={UPGRADE_GUIDE_URL} target="_blank" rel="noopener noreferrer" className="text-xs text-plex-orange hover:underline">
          Full upgrade guide →
        </a>
        <button type="button" className="text-xs text-gray-400 hover:text-white" aria-expanded={showOthers} onClick={() => setShowOthers((v) => !v)}>
          {showOthers ? 'Hide other setups' : 'Unraid, Portainer or automatic updates'}
        </button>
      </div>
      {showOthers && (
        <ul className="text-xs text-gray-300 space-y-1 list-disc pl-4" data-testid="other-setups">
          <li><span className="text-white">Unraid or Synology:</span> use the update (or re-pull) action on the Drovie container in the Docker or Container Manager page.</li>
          <li><span className="text-white">Portainer:</span> open the Drovie stack, choose Update the stack and turn on Re-pull image.</li>
          <li><span className="text-white">Automatically:</span> run Watchtower beside Drovie, or schedule the command above. Both follow <code>DROVIE_VERSION</code>, and the backup still runs.</li>
        </ul>
      )}
    </div>
  );
};

HowToUpdate.displayName = 'HowToUpdate';

const StatusPill: React.FC<{ state: ReturnType<typeof updateState>['kind'] }> = ({ state }) => {
  const map: Record<string, [string, string]> = {
    available: ['Update available', 'bg-plex-orange/20 text-plex-orange border-plex-orange/40'],
    current: ['Up to date', 'bg-green-900/50 text-green-300 border-green-600/30'],
    error: ['Check failed', 'bg-yellow-900/40 text-yellow-300 border-yellow-600/30'],
    off: ['Checks off', 'bg-gray-800 text-gray-300 border-gray-600/40'],
    unchecked: ['Not checked yet', 'bg-gray-800 text-gray-300 border-gray-600/40'],
    dev: ['Development build', 'bg-gray-800 text-gray-300 border-gray-600/40'],
  };
  const [label, cls] = map[state];
  return <span className={`px-2 py-1 rounded text-xs font-medium border flex-shrink-0 ${cls}`}>{label}</span>;
};

UpdatesSettings.displayName = 'UpdatesSettings';

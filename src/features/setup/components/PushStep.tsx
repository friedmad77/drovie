import React, { useState } from 'react';
import { Button } from '../../../shared/components/ui/Button';
import { setupRequest } from '../api';

export interface PushRelayStatus {
  /** False when this server has its own Apple key, so the relay is never used. */
  available: boolean;
  enabled: boolean;
}

export interface PushStepProps {
  onBack: () => void;
  /** The owner answered; the summary is shown on the finish screen. */
  onDone: (summary: string, enabled: boolean) => void;
  initiallyEnabled?: boolean;
}

/**
 * iPhone push in the setup wizard (PLX-240). A server without its own Apple
 * key can only reach iPhones through the Drovie push relay at push.drovie.app,
 * so the owner is asked before the server ever contacts it.
 */
export const PushStep: React.FC<PushStepProps> = ({ onBack, onDone, initiallyEnabled = false }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choose = async (enabled: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await setupRequest<PushRelayStatus>('/push-relay', { enabled });
      onDone(enabled ? 'iPhone push through push.drovie.app' : 'iPhone push off', enabled);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the push setting');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h2 className="text-lg font-semibold">iPhone notifications</h2>
      <p className="text-sm text-gray-300">
        Apple only delivers notifications to the Drovie iPhone app from a server that holds Drovie's Apple key.
        Your server doesn't have one, so it can send them through the <strong>Drovie push relay</strong> at{' '}
        <code className="text-plex-orange">push.drovie.app</code>, which passes them on to Apple.
      </p>
      <ul className="text-sm text-gray-400 list-disc pl-5 space-y-1">
        <li>
          The relay only sees a generic &ldquo;You have a new notification&rdquo;. Titles, names and posters are
          encrypted so only each phone can read them.
        </li>
        <li>
          It keeps an anonymous install ID and a daily send count. No user names, titles or IP addresses
          (only a salted hash of the address, for rate limiting).
        </li>
        <li>
          Your server only contacts it when it has a notification to send to an iPhone. Nothing is sent now.
        </li>
        <li>Browser notifications and the in-app inbox don't use the relay and work either way.</li>
      </ul>
      <p className="text-sm text-gray-400">You can change this later in Settings › Notifications › Push.</p>
      {error && <p className="text-sm text-red-400" role="alert">{error}</p>}
      <div className="flex flex-wrap gap-2 justify-between">
        <Button variant="ghost" onClick={onBack} disabled={busy}>Back</Button>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => void choose(false)} disabled={busy}>Not now</Button>
          <Button onClick={() => void choose(true)} disabled={busy}>
            {initiallyEnabled ? 'Keep using the relay' : 'Use the relay'}
          </Button>
        </div>
      </div>
    </>
  );
};

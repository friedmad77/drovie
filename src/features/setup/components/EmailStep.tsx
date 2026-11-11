import React, { useEffect, useState } from 'react';
import { Button } from '../../../shared/components/ui/Button';
import { Input } from '../../../shared/components/ui/Input';
import { setupRequest } from '../api';

export interface EmailSetupStatus {
  provider: 'smtp' | 'resend';
  configured: boolean;
  smtp: {
    host: string | null;
    port: number;
    secure: boolean;
    username: string | null;
    passwordSet: boolean;
    fromAddress: string | null;
    fromName: string | null;
  };
  resend: { fromEmail: string | null; fromName: string | null; apiKeySet: boolean };
}

type Provider = 'smtp' | 'resend';

export interface EmailStepProps {
  onBack: () => void;
  /** Email was saved (and the connection test was run or passed over). */
  onDone: (summary: string) => void;
  /** The owner skipped email; Settings will remind them. */
  onSkip: () => void;
  busy?: boolean;
}

const link = (href: string, text: string) => (
  <a className="text-plex-orange underline" href={href} target="_blank" rel="noreferrer">{text}</a>
);

/**
 * Email in the setup wizard: SMTP or Resend. Saving switches email
 * notifications on and then checks the connection. Nothing is sent.
 */
export const EmailStep: React.FC<EmailStepProps> = ({ onBack, onDone, onSkip, busy: parentBusy = false }) => {
  const [status, setStatus] = useState<EmailSetupStatus | null>(null);
  const [provider, setProvider] = useState<Provider>('smtp');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('587');
  const [secure, setSecure] = useState(false);
  const [secureTouched, setSecureTouched] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [fromAddress, setFromAddress] = useState('');
  const [fromName, setFromName] = useState('');
  const [resendKey, setResendKey] = useState('');
  const [resendFrom, setResendFrom] = useState('');
  const [resendName, setResendName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [testFailed, setTestFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setupRequest<EmailSetupStatus>('/email')
      .then(current => {
        if (cancelled) return;
        setStatus(current);
        setProvider(current.provider);
        setHost(current.smtp.host ?? '');
        setPort(String(current.smtp.port || 587));
        setSecure(current.smtp.secure);
        setSecureTouched(!!current.smtp.host);
        setUsername(current.smtp.username ?? '');
        setFromAddress(current.smtp.fromAddress ?? '');
        setFromName(current.smtp.fromName ?? '');
        setResendFrom(current.resend.fromEmail ?? '');
        setResendName(current.resend.fromName ?? '');
      })
      .catch(err => { if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load email settings'); });
    return () => { cancelled = true; };
  }, []);

  const changePort = (value: string) => {
    setPort(value);
    // Port 465 means TLS from the start; 587 upgrades with STARTTLS. Follow the
    // port until the owner picks for themselves.
    if (!secureTouched) setSecure(value.trim() === '465');
  };

  const ready = provider === 'smtp'
    ? !!host.trim() && !!port.trim() && !!fromAddress.trim()
    : (!!resendKey.trim() || !!status?.resend.apiKeySet) && !!resendFrom.trim();

  const working = busy || parentBusy;

  const save = async () => {
    setBusy(true);
    setError(null);
    setTestFailed(null);
    try {
      const body = provider === 'smtp'
        ? {
            provider,
            smtpHost: host.trim(),
            smtpPort: Number(port),
            smtpSecure: secure,
            smtpUsername: username.trim(),
            smtpPassword: password,
            fromAddress: fromAddress.trim(),
            fromName: fromName.trim(),
          }
        : {
            provider,
            resendApiKey: resendKey.trim(),
            resendFromEmail: resendFrom.trim(),
            resendFromName: resendName.trim(),
          };
      const saved = await setupRequest<EmailSetupStatus>('/email', body);
      setStatus(saved);
      setPassword('');
      setResendKey('');
      const summary = provider === 'smtp' ? `SMTP (${host.trim()})` : 'Resend';
      const test = await setupRequest<{ success: boolean; message: string }>('/email/test', {});
      if (test.success) {
        onDone(summary);
      } else {
        setTestFailed(test.message || 'The connection test failed.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save email settings');
    } finally {
      setBusy(false);
    }
  };

  const savedSummary = status?.provider === 'smtp' ? `SMTP (${status.smtp.host ?? ''})` : 'Resend';

  return (
    <>
      <h2 className="text-lg font-semibold">Email (optional)</h2>
      <p className="text-sm text-gray-400">
        Email tells people when their requests arrive. Push notifications work without it, so you can
        skip this and set it up later in Settings.
      </p>
      {status?.configured && (
        <p className="text-xs text-green-400">Email is already set up with {savedSummary}.</p>
      )}

      {status === null && !error && <p className="text-sm text-gray-400">Loading…</p>}

      {status && (
        <div className="space-y-3">
          <fieldset className="flex gap-4 text-sm">
            <legend className="sr-only">Email provider</legend>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="radio" name="email-provider" checked={provider === 'smtp'} onChange={() => setProvider('smtp')} />
              SMTP (any mail provider)
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="radio" name="email-provider" checked={provider === 'resend'} onChange={() => setProvider('resend')} />
              Resend
            </label>
          </fieldset>

          {provider === 'smtp' ? (
            <div className="space-y-2">
              <p className="text-xs text-gray-400">
                Any mail provider works. For Gmail use smtp.gmail.com, port 587, and an{' '}
                {link('https://myaccount.google.com/apppasswords', 'app password')}.
              </p>
              <Input aria-label="SMTP server" placeholder="SMTP server, like smtp.gmail.com" value={host} onChange={e => setHost(e.target.value)} />
              <div className="flex items-center gap-3">
                <input
                  aria-label="SMTP port"
                  type="number"
                  min={1}
                  max={65535}
                  className="w-28 px-3 py-2 rounded-lg bg-gray-700 border-2 border-gray-600 text-white focus:outline-none focus:ring-2 focus:ring-plex-orange"
                  placeholder="587"
                  value={port}
                  onChange={e => changePort(e.target.value)}
                />
                <label className="flex items-center gap-2 text-sm text-gray-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={secure}
                    onChange={() => { setSecureTouched(true); setSecure(s => !s); }}
                  />
                  Use TLS from the start (port 465)
                </label>
              </div>
              <Input aria-label="SMTP username" autoComplete="off" placeholder="Username (often your email address)" value={username} onChange={e => setUsername(e.target.value)} />
              <Input
                aria-label="SMTP password"
                type="password"
                autoComplete="new-password"
                placeholder={status.smtp.passwordSet ? 'Password (saved; leave blank to keep)' : 'Password or app password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
              />
              <Input aria-label="From address" type="email" placeholder="Send from, like requests@example.com" value={fromAddress} onChange={e => setFromAddress(e.target.value)} />
              <Input aria-label="From name" placeholder="From name (optional)" value={fromName} onChange={e => setFromName(e.target.value)} />
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-gray-400">
                Create an API key at {link('https://resend.com/api-keys', 'resend.com')}. The address you send
                from must be on a domain you have verified there.
              </p>
              <Input
                aria-label="Resend API key"
                type="password"
                autoComplete="off"
                placeholder={status.resend.apiKeySet ? 'Resend API key (saved; leave blank to keep)' : 'Resend API key'}
                value={resendKey}
                onChange={e => setResendKey(e.target.value)}
              />
              <Input aria-label="Resend from address" type="email" placeholder="Send from, like requests@example.com" value={resendFrom} onChange={e => setResendFrom(e.target.value)} />
              <Input aria-label="Resend from name" placeholder="From name (optional)" value={resendName} onChange={e => setResendName(e.target.value)} />
            </div>
          )}
        </div>
      )}

      {testFailed && (
        <div role="alert" className="bg-yellow-900/40 border border-yellow-600 rounded-lg p-3 text-sm text-yellow-100 space-y-2">
          <p>Saved, but the connection test failed: {testFailed}</p>
          <p>Check the details and save again, or continue and fix it later in Settings.</p>
        </div>
      )}

      {error && (
        <div role="alert" className="bg-red-900/50 border border-red-600 rounded-lg p-3 text-sm text-red-200">
          {error}
        </div>
      )}

      <div className="flex gap-3 justify-between">
        <Button variant="ghost" onClick={onBack} disabled={working}>Back</Button>
        <div className="flex gap-3">
          {testFailed ? (
            <Button variant="ghost" onClick={() => onDone(savedSummary)} disabled={working}>Continue anyway</Button>
          ) : status?.configured ? (
            <Button variant="ghost" onClick={() => onDone(savedSummary)} disabled={working}>Keep current</Button>
          ) : (
            <Button variant="ghost" onClick={onSkip} disabled={working}>Skip</Button>
          )}
          <Button onClick={() => void save()} disabled={working || status === null || !ready}>
            {busy ? 'Checking…' : 'Save and test'}
          </Button>
        </div>
      </div>
    </>
  );
};

EmailStep.displayName = 'EmailStep';

export default EmailStep;

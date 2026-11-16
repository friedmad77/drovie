// End-to-end encryption for relayed iOS pushes (PLX-240).
//
// When the app subscribes it generates a random 256-bit key, keeps it in the
// keychain group it shares with its notification service extension, and
// sends it to this server over the app's own authenticated API. In relay mode
// the server seals the real notification with that key, so the relay only
// ever sees a generic alert and ciphertext. The extension opens the box and
// rewrites the banner before iOS shows it.
//
// Format: AES-256-GCM, `enc` = base64(nonce[12] || ciphertext || tag[16]).
// That is exactly CryptoKit's `AES.GCM.SealedBox(combined:)`, so the Swift side
// needs no framing code.

import crypto from 'crypto';

export const PAYLOAD_ENCRYPTION_VERSION = 1;

/** What the extension gets back after decrypting. */
export interface SealedNotificationContent {
  title: string;
  body: string;
  type?: string;
  tag?: string;
  url?: string;
  requestId?: number | string;
  posterUrl?: string;
}

/** A base64 string that decodes to exactly 32 bytes, else null. */
export function parseEncryptionKey(value: unknown): Buffer | null {
  if (typeof value !== 'string' || value.length > 64) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const key = Buffer.from(value, 'base64');
  return key.length === 32 ? key : null;
}

export function sealNotification(content: SealedNotificationContent, key: Buffer): string {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(content), 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, ciphertext, cipher.getAuthTag()]).toString('base64');
}

/** Inverse of sealNotification. Used by tests; the device does this in Swift. */
export function openNotification(enc: string, key: Buffer): SealedNotificationContent {
  const raw = Buffer.from(enc, 'base64');
  const nonce = raw.subarray(0, 12);
  const tag = raw.subarray(raw.length - 16);
  const ciphertext = raw.subarray(12, raw.length - 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  return JSON.parse(plain) as SealedNotificationContent;
}

/**
 * The alert the relay sees and that shows if the extension can't decrypt (an
 * old app version with no key, or a key lost to a reinstall).
 */
export const GENERIC_ALERT = {
  title: 'Drovie',
  body: 'You have a new notification.',
} as const;

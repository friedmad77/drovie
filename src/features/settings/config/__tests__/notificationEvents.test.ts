import { describe, it, expect } from 'vitest';
import { getSectionForSetting } from '../categories';
import { NOTIFICATION_EVENT_KEYS } from '../../components/NotificationEventsSettings';

describe('What gets sent', () => {
  it('owns every key its table edits, so search and the save bar find them', () => {
    for (const key of NOTIFICATION_EVENT_KEYS) {
      const dbCategory = key.startsWith('push_') ? 'push' : 'email_config';
      expect(getSectionForSetting(key, dbCategory)).toBe('events');
    }
  });

  it('keeps the email page free of delivery timing', () => {
    expect(getSectionForSetting('email_delivery_admin_request', 'email_config')).toBe('events');
    expect(getSectionForSetting('smtp_host', 'email_config')).toBe('email');
  });
});

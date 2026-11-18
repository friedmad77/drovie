import { isAccountInServerUsers } from '../plexAuthService';

// PLX-392: membership is the plex.tv account id, else email. Never names.
describe('isAccountInServerUsers', () => {
  const serverUsers = [
    { id: '1001', email: 'owner@example.com', username: 'owner', title: 'owner', name: 'owner' },
    { id: '2002', email: 'friend@example.com', username: 'friend', title: 'friend', name: 'friend' },
    { id: '3003', title: 'Kids', name: 'Kids' }, // managed user: free-form name, no email
    { id: '1', username: 'Owner', name: 'Owner' }, // PMS-local owner row from /accounts
    { email: 'envowner@example.com', username: 'server-owner', title: 'Server Owner', name: 'server-owner' },
  ];

  it('admits a member by plex.tv account id', () => {
    expect(isAccountInServerUsers({ plexId: 2002 }, serverUsers)).toBe(true);
    expect(isAccountInServerUsers({ plexId: '3003' }, serverUsers)).toBe(true);
  });

  it('admits by email when the entry has no id', () => {
    expect(isAccountInServerUsers({ plexId: 9999, email: 'EnvOwner@example.com' }, serverUsers)).toBe(true);
  });

  it('refuses an outsider whose username matches a managed user name', () => {
    // The old any-name-to-any-name match let this through.
    expect(isAccountInServerUsers({ plexId: 5555, email: 'stranger@example.com' }, serverUsers)).toBe(false);
  });

  it('never matches PMS-local ids 0 and 1', () => {
    expect(isAccountInServerUsers({ plexId: 1 }, serverUsers)).toBe(false);
    expect(isAccountInServerUsers({ plexId: '0' }, [{ id: '0' }])).toBe(false);
  });

  it('refuses when neither id nor email is known', () => {
    expect(isAccountInServerUsers({}, serverUsers)).toBe(false);
  });
});

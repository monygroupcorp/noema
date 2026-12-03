import { afterEach, describe, expect, it, vi } from 'vitest';
import { doorPath, entryPath, signInPath } from './entry';
import { setPendingToken, takeLegacySession } from './api';

// Every surface that turns a visitor away for want of an account sends them through `doorPath`,
// so signing in hands them back to the page they were already on. The pair with `safeNext` in
// Onboard.tsx is the whole contract: this side encodes it, that side refuses anything off-site.

describe('doorPath', () => {
  it('carries the page the visitor was on, so signing in returns them to it', () => {
    expect(doorPath('/teams')).toBe('/onboard?next=%2Fteams');
  });

  it('encodes a path that carries its own query, rather than truncating at the ?', () => {
    const url = new URL(doorPath('/review?tab=held'), 'https://noema.example');
    expect(url.searchParams.get('next')).toBe('/review?tab=held');
  });

  it('is the bare door when there is nowhere in particular to return to', () => {
    expect(doorPath()).toBe('/onboard');
    expect(doorPath(null)).toBe('/onboard');
    expect(doorPath('')).toBe('/onboard');
  });
});

describe('entryPath', () => {
  it('sends a visitor we know nothing about to the door', () => {
    // No localStorage in this environment: no onboarded flag and no held login, which is
    // exactly the state of a browser that has never been here.
    expect(entryPath()).toBe('/onboard');
  });
});

describe('signInPath', () => {
  it('opens the door on its sign-in form, not on account creation', () => {
    const url = new URL(signInPath(), 'https://noema.example');
    expect(url.pathname).toBe('/onboard');
    expect(url.searchParams.get('signin')).toBe('1');
    expect(url.searchParams.has('next')).toBe(false);
  });

  it('carries the page it was pressed on, query and all', () => {
    const url = new URL(signInPath('/review?tab=held'), 'https://noema.example');
    expect(url.searchParams.get('signin')).toBe('1');
    expect(url.searchParams.get('next')).toBe('/review?tab=held');
  });
});

// The session provider restores asynchronously. Until it has, the multi-account store can be
// empty for a visitor who is in fact signed in: their token is still under the pre-multi-account
// key, or has been taken from it and is mid-refresh. "Open app" rendered in that window must not
// send them to the door.
describe('entryPath while a session is still being restored', () => {
  const store = new Map<string, string>();
  const stubStorage = () => vi.stubGlobal('localStorage', {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  });
  afterEach(() => { store.clear(); setPendingToken(null); vi.unstubAllGlobals(); });

  it('goes to the app for a held account', () => {
    stubStorage();
    store.set('noema-sessions', JSON.stringify({ accounts: [{ animaId: 'a1', token: 't' }], activeAnimaId: 'a1' }));
    expect(entryPath()).toBe('/app');
  });

  it('goes to the app for a legacy token the provider has not migrated yet', () => {
    stubStorage();
    store.set('noema-session', 'legacy-token');
    expect(entryPath()).toBe('/app');
  });

  it('goes to the app while that token is mid-migration and in neither store', () => {
    stubStorage();
    store.set('noema-session', 'legacy-token');
    const legacy = takeLegacySession();      // what the provider does on mount
    setPendingToken(legacy!.token);
    expect(store.has('noema-session')).toBe(false);
    expect(entryPath()).toBe('/app');
  });

  it('still sends a browser with no login of any kind to the door', () => {
    stubStorage();
    expect(entryPath()).toBe('/onboard');
  });
});

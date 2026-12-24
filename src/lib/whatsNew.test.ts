import { describe, expect, it } from 'vitest';
import { dismissRelease, LATEST_RELEASE, shouldShowRelease, WHATS_NEW_STORAGE_KEY } from './whatsNew';

const memory = () => {
  const values = new Map<string,string>();
  return { getItem: (key:string) => values.get(key) ?? null, setItem: (key:string,value:string) => { values.set(key,value); } };
};

describe('User-facing release notice', () => {
  it('shows for a returning journal until explicitly dismissed, then stays hidden', () => {
    const storage = memory();
    expect(shouldShowRelease(storage,true)).toBe(true);
    expect(shouldShowRelease(storage,true)).toBe(true);
    dismissRelease(storage);
    expect(storage.getItem(WHATS_NEW_STORAGE_KEY)).toBe(LATEST_RELEASE.id);
    expect(shouldShowRelease(storage,true)).toBe(false);
  });
  it('does not interrupt new-user onboarding; an actual future release appears once', () => {
    const storage = memory();
    expect(shouldShowRelease(storage,false)).toBe(false);
    expect(shouldShowRelease(storage,true)).toBe(false);
    expect(shouldShowRelease(storage,true,'next-release')).toBe(true);
    dismissRelease(storage,'next-release');
    expect(shouldShowRelease(storage,true,'next-release')).toBe(false);
  });
  it('storage failures cannot stop the journal opening', () => {
    const storage = { getItem: () => { throw Error('unavailable'); }, setItem: () => { throw Error('unavailable'); } };
    expect(shouldShowRelease(storage,false)).toBe(false);
    expect(shouldShowRelease(storage,true)).toBe(true);
    expect(() => dismissRelease(storage)).not.toThrow();
  });
});

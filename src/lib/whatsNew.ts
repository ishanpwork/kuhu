// Increment this ID only when a new user-facing update should be announced.
// Keep it independent from the service-worker build/cache stamp.
export const LATEST_RELEASE = {
  id: 'home-calendar-vitals-1',
  title: "What's new in Kuhu",
  items: [
    'Your full monthly calendar is now on Home.',
    'Symptoms has one simple place to log how you feel.',
    'Log vitals keeps temperature, tests and other manual readings together.',
    'Clearing symptoms keeps your period and vitals records safe.',
  ],
} as const;

export const WHATS_NEW_STORAGE_KEY = 'kuhu:whats-new:dismissed';

type ReleaseStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function shouldShowRelease(
  storage: ReleaseStorage,
  existingJournal: boolean,
  releaseId: string = LATEST_RELEASE.id
): boolean {
  if (!existingJournal) {
    // New users are already seeing the current app in onboarding.
    dismissRelease(storage, releaseId);
    return false;
  }
  try {
    return storage.getItem(WHATS_NEW_STORAGE_KEY) !== releaseId;
  } catch {
    return true;
  }
}

export function dismissRelease(storage: ReleaseStorage, releaseId: string = LATEST_RELEASE.id) {
  try {
    storage.setItem(WHATS_NEW_STORAGE_KEY, releaseId);
  } catch {
    // The interface can still dismiss the notice for the current session.
  }
}

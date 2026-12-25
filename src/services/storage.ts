import { createSeedState } from '../data/seed';
import type { BobWorkspaceState } from '../types/bob';

const STORAGE_KEY = 'bob_workspace_v1';

/**
 * StorageAdapter abstraction so localStorage can be swapped cleanly
 * for Firebase Firestore or Supabase without touching UI components.
 */
export interface StorageAdapter {
  load(): BobWorkspaceState;
  save(state: BobWorkspaceState): void;
  reset(): BobWorkspaceState;
}

class LocalStorageAdapter implements StorageAdapter {
  load(): BobWorkspaceState {
    if (typeof window === 'undefined') {
      return createSeedState();
    }
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seeded = createSeedState();
        this.save(seeded);
        return seeded;
      }
      const parsed = JSON.parse(raw) as Partial<BobWorkspaceState>;
      if (
        !parsed ||
        !Array.isArray(parsed.pantry) ||
        !Array.isArray(parsed.errands) ||
        !Array.isArray(parsed.members)
      ) {
        const seeded = createSeedState();
        this.save(seeded);
        return seeded;
      }
      return parsed as BobWorkspaceState;
    } catch {
      const seeded = createSeedState();
      return seeded;
    }
  }

  save(state: BobWorkspaceState): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors gracefully
    }
  }

  reset(): BobWorkspaceState {
    const seeded = createSeedState();
    this.save(seeded);
    return seeded;
  }
}

export const storage: StorageAdapter = new LocalStorageAdapter();

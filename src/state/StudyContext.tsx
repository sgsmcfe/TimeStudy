import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { StudyStore, useStudySnapshot, type Snapshot } from './StudyStore';
import type { MediaState } from '../utils/mediaController';

const Ctx = createContext<StudyStore | null>(null);

export function StudyProvider({ store, children }: { store: StudyStore; children: ReactNode }) {
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}
export function useStore(): StudyStore {
  const s = useContext(Ctx);
  if (!s) throw new Error('StudyProvider missing');
  return s;
}
export function useStudy(): Snapshot & { store: StudyStore } {
  const store = useStore();
  const snap = useStudySnapshot(store);
  return { ...snap, store };
}
export function useMedia(): MediaState {
  const { media } = useStore();
  return useSyncExternalStore(media.subscribe, media.getSnapshot);
}

export type WithId<T> = T & { id: string };

export interface DocLike<T = unknown> {
  id: string;
  data(): T;
}

export interface DocChangeLike<T = unknown> {
  type: 'added' | 'modified' | 'removed';
  doc: DocLike<T>;
  oldIndex?: number;
  newIndex?: number;
}

export interface SnapshotLike<T = unknown> {
  docs: DocLike<T>[];
  docChanges(): DocChangeLike<T>[];
}

export function applyCollectionSnapshot<T>(
  cache: Map<string, WithId<T>>,
  prev: WithId<T>[] | null,
  snapshot: SnapshotLike<unknown>,
): WithId<T>[] {
  const changes = snapshot.docChanges();
  // Firestore supplies indices relative to the preceding change in this batch.
  // With no moves, replacing the changed slots avoids materializing snapshot.docs.
  if (prev && changes.length && changes.every(({ type, oldIndex, newIndex, doc }) =>
    type === 'modified' && oldIndex !== undefined && oldIndex === newIndex &&
    prev[oldIndex]?.id === doc.id)) {
    const next = prev.slice();
    for (const { doc, newIndex } of changes) {
      const item = { ...(doc.data() as T), id: doc.id };
      cache.set(doc.id, item);
      next[newIndex!] = item;
    }
    return next;
  }

  for (const change of changes) {
    if (change.type === 'removed') {
      cache.delete(change.doc.id);
    } else {
      cache.set(change.doc.id, { ...(change.doc.data() as T), id: change.doc.id });
    }
  }

  // In the SDK this getter builds a fresh array on each access.
  const docs = snapshot.docs;
  const next: WithId<T>[] = new Array(docs.length);
  for (let i = 0; i < docs.length; i++) {
    const doc = docs[i];
    let item = cache.get(doc.id);
    if (!item) {
      item = { ...(doc.data() as T), id: doc.id };
      cache.set(doc.id, item);
    }
    next[i] = item;
  }

  if (prev !== null && prev.length === next.length && prev.every((item, i) => item === next[i])) {
    return prev;
  }

  return next;
}

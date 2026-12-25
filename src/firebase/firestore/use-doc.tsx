'use client';
    
import { useState, useEffect } from 'react';
import {
  DocumentReference,
  getDocFromServer,
  onSnapshot,
  DocumentData,
  FirestoreError,
  DocumentSnapshot,
} from 'firebase/firestore';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';

/** Utility type to add an 'id' field to a given type T. */
type WithId<T> = T & { id: string };

/**
 * Interface for the return value of the useDoc hook.
 * @template T Type of the document data.
 */
export interface UseDocResult<T> {
  data: WithId<T> | null; // Document data with ID, or null.
  isLoading: boolean;       // True if loading.
  error: FirestoreError | Error | null; // Error object, or null.
  fromCache: boolean;       // True if the latest resolved snapshot came from local cache.
}

/**
 * React hook to subscribe to a single Firestore document in real-time.
 * Handles nullable references.
 * 
 * IMPORTANT! YOU MUST MEMOIZE the inputted memoizedTargetRefOrQuery or BAD THINGS WILL HAPPEN
 * use useMemo to memoize it per React guidence.  Also make sure that it's dependencies are stable
 * references
 *
 *
 * @template T Optional type for document data. Defaults to any.
 * @param {DocumentReference<DocumentData> | null | undefined} docRef -
 * The Firestore DocumentReference. Waits if null/undefined.
 * @returns {UseDocResult<T>} Object with data, isLoading, error, fromCache.
 */
export function useDoc<T = any>(
  memoizedDocRef: DocumentReference<DocumentData> | null | undefined,
  confirmCacheMiss = false,
): UseDocResult<T> {
  type StateDataType = WithId<T> | null;

  const [result, setResult] = useState<{
    target: DocumentReference<DocumentData>;
    data: StateDataType;
    fromCache: boolean;
  } | null>(null);
  const [errorState, setErrorState] = useState<{
    target: DocumentReference<DocumentData>;
    error: FirestoreError | Error;
  } | null>(null);

  useEffect(() => {
    if (!memoizedDocRef) {
      setResult(null);
      setErrorState(null);
      return;
    }

    let revision = 0;
    const unsubscribe = onSnapshot(
      memoizedDocRef,
      { includeMetadataChanges: true },
      (snapshot: DocumentSnapshot<DocumentData>) => {
        const current = ++revision;
        const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
        if (snapshot.metadata.fromCache && !snapshot.exists() && !isOffline) {
          // navigator.onLine can be true while Firestore is unreachable. Probe only
          // on an ambiguous miss. A newer live event or cleanup supersedes this probe.
          if (confirmCacheMiss) {
            void getDocFromServer(memoizedDocRef).catch(() => {
              if (current === revision) {
                setResult({ target: memoizedDocRef, data: null, fromCache: true });
              }
            });
          }
          // Successful probes also notify the metadata-enabled listener.
          return;
        }
        const data = snapshot.exists() ? ({ ...(snapshot.data() as T), id: snapshot.id } as WithId<T>) : null;
        setResult({ target: memoizedDocRef, data, fromCache: snapshot.metadata.fromCache });
        setErrorState(null);
      },
      (error: FirestoreError) => {
        revision++;
        const contextualError = new FirestorePermissionError({
          operation: 'get',
          path: memoizedDocRef.path,
        });

        setErrorState({ target: memoizedDocRef, error: contextualError });
        setResult(null);

        // trigger global error propagation
        // Revoking membership also cancels live queries. The account listener handles sign-out.
        if (error.code !== 'permission-denied') errorEmitter.emit('permission-error', contextualError);
      }
    );

    return () => { revision++; unsubscribe(); };
  }, [memoizedDocRef, confirmCacheMiss]); // Re-run if the memoizedDocRef changes.

  const hasResult = result !== null && result.target === memoizedDocRef;
  const error = errorState && errorState.target === memoizedDocRef ? errorState.error : null;
  const data = hasResult ? result.data : null;
  const fromCache = hasResult ? result.fromCache : false;
  const isLoading = Boolean(memoizedDocRef) && !hasResult && error === null;
  return { data, isLoading, error, fromCache };
}
'use client';

import { useState, useEffect } from 'react';
import {
  Query,
  onSnapshot,
  DocumentData,
  FirestoreError,
  QuerySnapshot,
  CollectionReference,
} from 'firebase/firestore';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { watchInitialQuery } from './watch-initial-query';
import { applyCollectionSnapshot, type WithId } from './collection-cache';

/** Utility type to add an 'id' field to a given type T. */
export type { WithId };

/**
 * Interface for the return value of the useCollection hook.
 * @template T Type of the document data.
 */
export interface UseCollectionResult<T> {
  data: WithId<T>[] | null; // Document data with ID, or null.
  isLoading: boolean;       // True if loading.
  error: FirestoreError | Error | null; // Error object, or null.
}

/* Internal implementation of Query:
  https://github.com/firebase/firebase-js-sdk/blob/c5f08a9bc5da0d2b0207802c972d53724ccef055/packages/firestore/src/lite-api/reference.ts#L143
*/
export interface InternalQuery extends Query<DocumentData> {
  _query: {
    path: {
      canonicalString(): string;
      toString(): string;
    }
  }
}

function getCollectionErrorPath(
  target: CollectionReference<DocumentData> | Query<DocumentData>,
): string {
  try {
    if (target.type === 'collection') {
      return (target as CollectionReference<DocumentData>).path || 'unknown';
    }

    const internal = target as unknown as Partial<InternalQuery>;
    const path = internal._query?.path?.canonicalString?.();

    return typeof path === 'string' && path.length > 0
      ? path
      : 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * React hook to subscribe to a Firestore collection or query in real-time.
 * Handles nullable references/queries.
 * 
 *
 * IMPORTANT! YOU MUST MEMOIZE the inputted memoizedTargetRefOrQuery or BAD THINGS WILL HAPPEN
 * use useMemo to memoize it per React guidence.  Also make sure that it's dependencies are stable
 * references
 *  
 * @template T Optional type for document data. Defaults to any.
 * @param {CollectionReference<DocumentData> | Query<DocumentData> | null | undefined} targetRefOrQuery -
 * The Firestore CollectionReference or Query. Waits if null/undefined.
 * @returns {UseCollectionResult<T>} Object with data, isLoading, error.
 */
export function useCollection<T = any>(
    memoizedTargetRefOrQuery: ((CollectionReference<DocumentData> | Query<DocumentData>) & {__memo?: boolean})  | null | undefined,
    recoverInitial = false,
): UseCollectionResult<T> {
  type ResultItemType = WithId<T>;
  type StateDataType = ResultItemType[] | null;

  const [result, setResult] = useState<{ target: typeof memoizedTargetRefOrQuery; data: StateDataType } | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [failure, setError] = useState<{
    target: typeof memoizedTargetRefOrQuery;
    error: FirestoreError | Error;
  } | null>(null);

  useEffect(() => {
    if (!memoizedTargetRefOrQuery) {
      setResult(null);
      setIsLoading(false);
      setError(null);
      return;
    }

    setIsLoading(true);
    setError(null);

    const cache = new Map<string, ResultItemType>();
    let prevRows: ResultItemType[] | null = null;

    // Directly use memoizedTargetRefOrQuery as it's assumed to be the final query
    const unsubscribe = watchInitialQuery<QuerySnapshot<DocumentData>, FirestoreError>(
      (next, fail) => onSnapshot(memoizedTargetRefOrQuery, next, fail),
      (snapshot: QuerySnapshot<DocumentData>) => {
        const nextRows = applyCollectionSnapshot<T>(cache, prevRows, snapshot);
        const unchanged = prevRows !== null && nextRows === prevRows;
        prevRows = nextRows;
        if (!unchanged) {
          setResult({ target: memoizedTargetRefOrQuery, data: nextRows });
        }
        setError(null);
        setIsLoading(false);
      },
      (error: FirestoreError) => {
        const path = getCollectionErrorPath(memoizedTargetRefOrQuery);

        console.error("[useCollection Error] Native Firebase Error:", error);

        const contextualError = new FirestorePermissionError({
          operation: 'list',
          path,
        });
        
        // Expose the original error message instead of purely swallowing it
        contextualError.message = `[Real Error: ${error.code}] ${error.message}\n\n` + contextualError.message;

        setError({
          target: memoizedTargetRefOrQuery,
          error: contextualError,
        });
        setResult(null)
        setIsLoading(false)

        // trigger global error propagation
        // Revoking membership also cancels live queries. The account listener handles sign-out.
        if (error.code !== 'permission-denied') errorEmitter.emit('permission-error', contextualError);
      },
      recoverInitial,
    );

    return unsubscribe;
  }, [memoizedTargetRefOrQuery, recoverInitial]); // Re-run if the target query/reference changes.
  if(memoizedTargetRefOrQuery && !memoizedTargetRefOrQuery.__memo) {
    throw new Error(memoizedTargetRefOrQuery + ' was not properly memoized using useMemoFirebase');
  }
  // Effects run after render. Never expose a previous camp while a new query is starting.
  const data = result && result.target === memoizedTargetRefOrQuery
    ? result.data
    : null;

  const error = failure && failure.target === memoizedTargetRefOrQuery
    ? failure.error
    : null;

  const loading = !!memoizedTargetRefOrQuery &&
    !error &&
    (isLoading || data === null);

  return { data, isLoading: loading, error };
}
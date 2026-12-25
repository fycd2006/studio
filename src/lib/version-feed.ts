import {
  collection, limit, onSnapshot, orderBy, query, startAfter, where,
  type Firestore, type QueryDocumentSnapshot,
} from "firebase/firestore";
import type { PlanVersion } from "@/types/plan";
import { versionPageSize } from "./version-chain";

export const versionsFor = (db: Firestore, planId: string) =>
  query(collection(db, "planVersions"), where("planId", "==", planId), orderBy("createdAt", "desc"));

function readVersion(entry: QueryDocumentSnapshot) {
  return { ...entry.data(), id: entry.id } as PlanVersion;
}

type Page = { ready: boolean; rows: PlanVersion[]; last?: QueryDocumentSnapshot; stop: () => void };
type View = { rows: PlanVersion[]; more: boolean; loading: boolean; failed: boolean };

// Each open page stays live. A moving cursor invalidates all later pages, even when
// two versions share a timestamp. DocumentSnapshot cursors include the ID tie-break.
export function versionFeed(db: Firestore, planId: string) {
  const pages: Page[] = [];
  let depth = 1;
  let view: View = { rows: [], more: false, loading: true, failed: false };
  let notify: (() => void) | undefined;

  function trim(from: number) {
    pages.splice(from).forEach(page => page.stop());
  }
  function publish(loading: boolean, failed = false) {
    view = { rows: pages.flatMap(p => p.rows), loading, failed,
      more: !failed && pages.at(-1)?.rows.length === versionPageSize };
    notify?.();
  }
  function watch() {
    const index = pages.length;
    const last = pages.at(-1)?.last;
    const pageQuery = query(versionsFor(db, planId), ...(last ? [startAfter(last)] : []), limit(versionPageSize));
    const page: Page = { ready: false, rows: [], stop: () => {} };
    pages.push(page);
    page.stop = onSnapshot(pageQuery, { includeMetadataChanges: true }, snapshot => {
      const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;
      if (pages[index] !== page || (snapshot.metadata.fromCache && !isOffline)) return;
      const tail = snapshot.docs.at(-1);
      if (page.last?.id !== tail?.id || page.last?.get("createdAt") !== tail?.get("createdAt")) {
        trim(index + 1);
      }
      page.ready = true;
      page.rows = snapshot.docs.map(readVersion);
      page.last = tail;
      if (pages.length < depth && pages.at(-1)?.rows.length === versionPageSize) watch();
      else publish(!pages.at(-1)?.ready);
    }, () => {
      if (pages[index] !== page) return;
      trim(index);
      publish(false, true);
    });
  }
  return {
    subscribe(listener: () => void) {
      notify = listener;
      watch();
      return () => { notify = undefined; trim(0); };
    },
    getSnapshot: () => view,
    active: () => Boolean(notify),
    loadMore() {
      if (!notify || view.loading || !view.more) return;
      depth = pages.length + 1;
      publish(true);
      watch();
    },
  };
}

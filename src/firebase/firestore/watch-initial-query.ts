// Firestore normally reconnects on its own. For startup queries only, replace
// one silent listener at the same point as the existing slow-loading prompt.
// The replacement can finish even on a very slow link. Never loop or restart
// a healthy subscription, including one with a confirmed empty result.
export function watchInitialQuery<T, E extends { code: string }>(
  listen: (next: (value: T) => void, fail: (error: E) => void) => () => void,
  next: (value: T) => void,
  fail: (error: E) => void,
  recover: boolean,
) {
  let generation = 0;
  let responded = false;
  let stop: () => void;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function start() {
    const current = ++generation;
    if (current > 1) stop();
    stop = listen(value => {
      if (current !== generation) return;
      clearTimeout(timer);
      responded = true;
      next(value);
    }, error => {
      if (current !== generation) return;
      clearTimeout(timer);
      if (recover && current === 1 && !responded &&
          ["aborted", "deadline-exceeded", "unavailable"].includes(error.code)) {
        timer = setTimeout(start, 500);
        return;
      }
      fail(error);
    });
  }

  if (recover) timer = setTimeout(start, 4000);
  start();
  return () => {
    generation++;
    clearTimeout(timer);
    stop();
  };
}

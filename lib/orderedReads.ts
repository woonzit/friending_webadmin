/**
 * The reads of one page that overlap each other and the page's own saves (D-173, W08).
 *
 * A read says how things were when it was asked for. Its answer is shown only while nothing newer is known: no read that
 * started later has been shown, and no save of the page has been answered since it started. What is newer is decided by
 * when a read started, never by the revisions in its answer: a state that looks older in a LATER read is real (another
 * operator's, or a Core that was rolled back), and is shown.
 *
 * An overtaken read is no answer for the caller that asked for it either. That caller gets the answer of the newest
 * read; if a save came after every read so far, there is none yet, and the question is asked once more.
 */
export function createOrderedReads<T>() {
  let started = 0;
  /** The reads up to this one are not shown (any more). */
  let outdated = 0;
  let newest: Promise<T> | null = null;
  /** `ask` resolves to the function that shows its answer and returns what the caller wants to know of it. */
  function read(ask: () => Promise<() => T>): Promise<T> {
    const at = ++started;
    const answer = ask().then((show) => {
      if (at <= outdated) return newest ?? read(ask);
      outdated = at;
      return show();
    });
    newest = answer;
    return answer;
  }
  return {
    read,
    /** A save was answered, or its answer did not arrive: whatever was asked for before may be out of date. */
    written() { outdated = started; newest = null; },
  };
}

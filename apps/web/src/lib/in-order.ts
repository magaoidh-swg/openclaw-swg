// The form's tools of one request, one after another (#501). The Writer may call two of them in one step, and each
// answers with the form read back: started together, the one that ends first reads the form before the other has
// written, and the Writer is told that what the other set is missing. In a line, every answer holds what the calls
// before it set.

/**
 * A line of work: each piece starts when the one before it has ended, whether that one answered or threw. What a
 * piece answers or throws goes to whoever gave it.
 */
export function inOrder(): <T>(work: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return (work) => {
    const mine = last.then(work);
    last = mine.catch(() => undefined);
    return mine;
  };
}

/**
 * Runs jobs one at a time, in the order they were asked for, with `gap` ms after each one that says it opened
 * something. ↯ HACK pressed on eight cards in a row opens eight tabs one by one, never all at once.
 */
export function oneByOne(gap: number) {
  let line: Promise<unknown> = Promise.resolve();
  return (job: () => Promise<boolean>): Promise<void> => {
    const turn = line
      .then(job)
      .catch(() => false)
      .then((opened) => (opened ? new Promise<void>((done) => setTimeout(done, gap)) : undefined));
    line = turn;
    return turn;
  };
}

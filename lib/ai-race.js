// ─────────────────────────────────────────────
// Zenobyza · lib/ai-race.js
// Fast, reliable answering: start the first engine; if it is slow, start the next one beside it;
// if it fails, start the next one at once. The first good answer wins. Never waits past the deadline.
// ─────────────────────────────────────────────

/** engines: [{ name, run: () => Promise<{ text, … }> }] → the winning result, or throws one readable error. */
export function race(engines, { hedgeMs = 5000, deadlineMs = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    const notes = [];
    let next = 0, running = 0, done = false, hedge = null;

    const finish = (err, res) => {
      if (done) return;
      done = true;
      clearTimeout(hedge);
      clearTimeout(deadline);
      if (err) reject(err); else resolve(res);
    };
    const fail = () => finish(new Error(`No AI engine answered (${notes.join(' | ') || 'timed out'})`));
    const deadline = setTimeout(fail, deadlineMs);

    const start = () => {
      clearTimeout(hedge);
      if (done || next >= engines.length) return;
      const engine = engines[next++];
      running++;
      if (next < engines.length) hedge = setTimeout(start, hedgeMs);
      Promise.resolve()
        .then(engine.run)
        .then((res) => {
          if (!res?.text) throw new Error('empty reply');
          finish(null, { ...res, engine: engine.name });
        })
        .catch((e) => {
          running--;
          notes.push(`${engine.name}: ${String(e?.message || 'failed').split('\n')[0].slice(0, 80)}`);
          if (next < engines.length) start();
          else if (!running) fail();
        });
    };

    if (!engines.length) return fail();
    start();
  });
}

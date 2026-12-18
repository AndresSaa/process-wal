import type { Wal, WalCursor, WalEntry, WalStats } from "./types.js";
import { assertSequenceSpace, checkSeq, walClosed } from "./validate.js";

/**
 * Create an in-memory no-op `Wal<T>` with no disk I/O.
 * Mirrors the lifecycle, option/sequence validation, and error codes of
 * `createWal` as a dependency-injection seam for optional persistence.
 */
export function createNoopWal<T = unknown>(): Wal<T> {
  let seq = 0;
  let checkpointSeq = 0;
  let closed = false;
  const check = (): void => {
    if (closed) throw walClosed();
  };
  // The seam is only useful if it fails where the real WAL fails, so the
  // sequence space is exhausted here too rather than silently going unsafe.
  // Mirrors createWal: close is the one method safe to call twice.
  const close = (): void => {
    closed = true;
  };

  return {
    append() {
      check();
      assertSequenceSpace(seq, 1);
      return ++seq;
    },
    appendMany(values: T[]) {
      check();
      assertSequenceSpace(seq, values.length);
      return values.map(() => ++seq);
    },
    checkpoint(nextCheckpoint: number) {
      check();
      checkSeq(nextCheckpoint, "checkpoint");
      if (nextCheckpoint > checkpointSeq) {
        checkpointSeq = nextCheckpoint;
        seq = Math.max(seq, nextCheckpoint);
      }
    },
    replay() {
      check();
      return [];
    },
    cursor(): WalCursor<T> {
      check();
      const iterator = (async function* (): AsyncGenerator<WalEntry<T>> {})();
      return Object.assign(iterator, {
        async [Symbol.asyncDispose]() {
          await iterator.return(undefined);
        },
      });
    },
    compact() {
      check();
    },
    stats(): WalStats {
      check();
      // Nothing is stored, so nothing is pending and nothing is reclaimable.
      // Only the sequence bookkeeping is real, and it mirrors createWal.
      return {
        lastSeq: seq,
        checkpoint: checkpointSeq,
        pendingEntries: 0,
        bytes: 0,
        reclaimableBytes: 0,
      };
    },
    close,
    [Symbol.dispose]: close,
  };
}

// The public contract, and nothing else. Every type here is re-exported from
// index.ts, and every type index.ts exports is here — so this file answers
// "what does a consumer get?" on its own.
//
// Types that describe how a module talks to another module stay with that
// module: WalAccounting in scan.ts, Accounting in accounting.ts,
// FrozenCursorOptions in cursor.ts. Centralising those would cost this file its
// one useful property.

/**
 * Configuration for `createWal`. Every option is optional; invalid values
 * throw `RangeError` at construction rather than at first use.
 */
export interface WalOptions {
  /** Directory that owns wal.jsonl and wal.checkpoint. Default: ./data. */
  dir?: string;
  /**
   * Flush each mutation to storage instead of stopping at the page cache.
   * Covers appends, checkpoints, compaction, and `close()`. Default: false.
   */
  fsync?: boolean;
  /**
   * Run `compact()` on an unref'ed timer (in ms), or `null` to disable.
   * Failures emit a `ProcessWalWarning` via `process.emitWarning`. Default: null.
   */
  compactInterval?: number | null;
  /** Maximum UTF-8 bytes for one complete JSONL record on write. Default: 1 MiB. */
  maxEntryBytes?: number;
  /**
   * Reject a record already on disk that exceeds this many bytes with
   * `ERR_ENTRY_TOO_LARGE` at open, instead of reading it. Default: null.
   *
   * Off by default: lowering it below what a log was written with makes that log
   * unreadable, so it is opt-in for directories you do not fully trust rather
   * than a mirror of maxEntryBytes.
   */
  maxReadEntryBytes?: number | null;
}

/** A persisted value and its instance-monotonic sequence number. */
export interface WalEntry<T = unknown> {
  seq: number;
  value: T;
}

export interface CursorOptions {
  /** Exclude entries at or below this sequence number. */
  fromSeq?: number;
}

/**
 * A frozen snapshot stream that owns a file descriptor. Disposing it releases
 * that descriptor, which is what lets a deferred compact() finally run.
 */
export interface WalCursor<T = unknown> extends AsyncIterableIterator<
  WalEntry<T>
> {
  [Symbol.asyncDispose](): Promise<void>;
}

/** A snapshot of the log's size and position, for policy and metrics. */
export interface WalStats {
  /** Highest sequence number issued by this instance. */
  lastSeq: number;
  /** Highest sequence number marked processed. */
  checkpoint: number;
  /** Records above the checkpoint — what replay() would return. */
  pendingEntries: number;
  /** Current size of the log in bytes. */
  bytes: number;
  /** Bytes that compact() would release right now. */
  reclaimableBytes: number;
}

/**
 * Single-writer write-ahead log. Stable error `code` properties (not exported
 * error classes) form the error contract:
 * - `ERR_WAL_CLOSED`: thrown by every method except `close()` once closed.
 * - `ERR_WAL_UNUSABLE`: thrown by every method except `close()` after a failed
 *   or partial log write; close the instance and open a new one to heal the tail.
 * - `ERR_ENTRY_TOO_LARGE`: thrown by `append`/`appendMany` past `maxEntryBytes`,
 *   or by `createWal` when an on-disk record exceeds `maxReadEntryBytes`.
 * - `ERR_ENTRY_NOT_SERIALIZABLE`: thrown by `append`/`appendMany` when
 *   `JSON.stringify` throws or returns `undefined`.
 */
export interface Wal<T = unknown> {
  /**
   * Synchronous. Persists a JSON-serializable value to the page cache (or
   * storage when `fsync: true`) before returning its monotonic sequence number.
   * Throws `ERR_WAL_CLOSED`, `ERR_WAL_UNUSABLE`, `ERR_ENTRY_NOT_SERIALIZABLE`,
   * `ERR_ENTRY_TOO_LARGE`, or `RangeError` if sequence space is exhausted.
   */
  append(value: T): number;
  /**
   * Synchronous. Encodes the full batch before writing (an unserializable or
   * oversized entry leaves the log and sequence untouched), then persists with
   * one write and one flush. Non-transactional across crashes (a crash mid-write
   * may leave a healed prefix); an empty array is a no-op.
   * Throws `ERR_WAL_CLOSED`, `ERR_WAL_UNUSABLE`, `ERR_ENTRY_NOT_SERIALIZABLE`,
   * `ERR_ENTRY_TOO_LARGE`, or `RangeError` if sequence space is exhausted.
   */
  appendMany(values: T[]): number[];
  /**
   * Synchronous atomic replacement marking every entry through `seq` as
   * processed. Lower or equal values are no-ops; advancing past `lastSeq`
   * raises `lastSeq`. Throws `RangeError` for invalid `seq`, `ERR_WAL_CLOSED`,
   * or `ERR_WAL_UNUSABLE`.
   */
  checkpoint(seq: number): void;
  /**
   * Materializes entries with `seq > checkpoint` in append order.
   * Throws `ERR_WAL_CLOSED` or `ERR_WAL_UNUSABLE`.
   */
  replay(): Array<WalEntry<T>>;
  /**
   * Streams a frozen snapshot (checkpoint and file size fixed at creation),
   * holding its own file descriptor until exhausted or disposed (`await using`)
   * and deferring `compact()` while open.
   * Throws `RangeError` for invalid `fromSeq`, `ERR_WAL_CLOSED`, or `ERR_WAL_UNUSABLE`.
   */
  cursor(options?: CursorOptions): WalCursor<T>;
  /**
   * Synchronous atomic rewrite removing checkpointed records, or deferred while
   * any cursor is open. A failed rename restores the writer and keeps the
   * instance usable. Throws `ERR_WAL_CLOSED` or `ERR_WAL_UNUSABLE`.
   */
  compact(): void;
  /**
   * Reads the log's position and byte accounting from memory without touching
   * disk (`pendingEntries` equals `replay().length`; `reclaimableBytes` equals
   * what `compact()` would free). Throws `ERR_WAL_CLOSED` or `ERR_WAL_UNUSABLE`.
   */
  stats(): WalStats;
  /**
   * Synchronous and idempotent. Clears any `compactInterval` timer, flushes
   * when `fsync: true`, and releases the writer descriptor. Never throws
   * `ERR_WAL_CLOSED` or `ERR_WAL_UNUSABLE`.
   */
  close(): void;
  /** Alias for close(), so `using wal = createWal()` releases it. */
  [Symbol.dispose](): void;
}

// Follow an append-only JSON-lines file inside a container (gm-bridge-events.jsonl,
// agent-inbox.jsonl) by byte offset, kept in memory. One exec per read: `wc -c`
// and `stat` for size and inode, then the new bytes with `tail -c +N | head -c`.
//
// - A missing file reads as nothing; the offset goes back to 0, so the file is
//   read from the start once it appears.
// - Rotation (the file got shorter, or a new inode) starts again at 0.
// - A torn last line (a writer mid-append) waits for the next read.

import { completeLines, parseTailOutput, TAIL_SH } from "./bridge.js";

/** Most bytes one read takes; the next read continues. */
export const TAIL_CHUNK_BYTES = 256 * 1024;

export type TailExec = (cmd: string[], signal?: AbortSignal) => Promise<{ code: number; stdout: string; stderr: string }>;

export interface Tailer {
  /** New complete lines since the last read (or since `prime`). */
  read(signal?: AbortSignal): Promise<string[]>;
  /**
   * Set the offset without returning lines: "end" skips everything written so
   * far; a number keeps only about that many trailing bytes (whole lines).
   * Called once before the first read; read() primes at "end" otherwise.
   */
  prime(from: "end" | number, signal?: AbortSignal): Promise<void>;
  /** Continue from a position saved earlier (see `position`). A file that was replaced since is read from its start. */
  primeAt(offset: number, inode: string | undefined): void;
  /** Where the next read starts; undefined before priming. Save it to lose nothing across a restart. */
  position(): { offset: number; inode?: string } | undefined;
  readonly primed: boolean;
}

export function createTailer(path: string, exec: TailExec, chunk = TAIL_CHUNK_BYTES): Tailer {
  let offset: number | undefined;
  let inode: string | undefined;
  /** After priming into the middle of a file, the first line read is torn: drop it. */
  let dropFirst = false;

  async function fetch(from: number, max: number, signal?: AbortSignal) {
    const r = await exec(["sh", "-c", TAIL_SH, "sh", path, String(from), String(max)], signal);
    if (r.code !== 0) throw new Error(`cannot read ${path}: ${(r.stderr || r.stdout).trim().slice(0, 300)}`);
    return parseTailOutput(r.stdout);
  }

  return {
    get primed() {
      return offset !== undefined;
    },

    async prime(from, signal) {
      const h = await fetch(0, 0, signal);
      if (h.missing) {
        offset = 0;
        inode = undefined;
        return;
      }
      inode = h.inode;
      if (from === "end") {
        offset = h.size;
        return;
      }
      // One byte early, so a line that starts exactly at the cut is not lost:
      // read() then drops everything up to the first newline.
      offset = Math.max(0, h.size - Math.max(0, from) - 1);
      dropFirst = offset > 0;
    },

    primeAt(at, node) {
      offset = Math.max(0, at);
      inode = node;
      dropFirst = false;
    },

    position() {
      return offset === undefined ? undefined : { offset, ...(inode !== undefined ? { inode } : {}) };
    },

    async read(signal) {
      if (offset === undefined) {
        await this.prime("end", signal);
        return [];
      }
      for (let attempt = 0; attempt < 2; attempt++) {
        const h = await fetch(offset, chunk, signal);
        if (h.missing) {
          offset = 0;
          inode = undefined;
          return [];
        }
        if (h.size < offset || (inode !== undefined && h.inode !== inode)) {
          // Rotated or replaced: read the new file from its start.
          offset = 0;
          inode = h.inode;
          dropFirst = false;
          continue;
        }
        inode = h.inode;
        let body = h.body;
        if (dropFirst) {
          const nl = body.indexOf("\n");
          if (nl < 0) return [];
          offset += Buffer.byteLength(body.slice(0, nl + 1), "utf8");
          body = body.slice(nl + 1);
          dropFirst = false;
        }
        const { lines, bytes } = completeLines(body);
        offset += bytes;
        return lines;
      }
      return [];
    },
  };
}

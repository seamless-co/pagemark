import type { FilePieces } from "pagemark-engine";

/**
 * NOTE: how much of a file is read from its Blob at a time, and how many such pieces are kept. The engine asks for
 * many small pieces, so each reaches the Blob seldom, and the file is never held whole.
 */
const PIECE_BYTES = 1 << 20;
const PIECES_KEPT = 8;

/** NOTE: reading a Blob at once, which a worker can and a page cannot. */
declare const FileReaderSync: { new (): { readAsArrayBuffer(blob: Blob): ArrayBuffer } };

export type BlobPiecesOptions = {
  /** NOTE: reads the bytes from `start` up to `end` at once; a test stands in for a worker's own reader. */
  readSlice?: (blob: Blob, start: number, end: number) => Uint8Array;
  pieceBytes?: number;
  piecesKept?: number;
};

const readSliceAtOnce = (blob: Blob, start: number, end: number) => new Uint8Array(new FileReaderSync().readAsArrayBuffer(blob.slice(start, end)));

/** NOTE: a Blob as a file the engine reads a piece at a time. */
export function blobPieces(blob: Blob, options: BlobPiecesOptions = {}): FilePieces {
  const readSlice = options.readSlice ?? readSliceAtOnce;
  const pieceBytes = options.pieceBytes ?? PIECE_BYTES;
  const piecesKept = options.piecesKept ?? PIECES_KEPT;
  /** NOTE: oldest first, so the piece let go is the one asked for least lately. */
  const kept = new Map<number, Uint8Array>();

  const piece = (order: number): Uint8Array => {
    const known = kept.get(order);
    if (known) {
      kept.delete(order);
      kept.set(order, known);
      return known;
    }
    const start = order * pieceBytes;
    const read = readSlice(blob, start, Math.min(blob.size, start + pieceBytes));
    kept.set(order, read);
    const oldest = kept.keys().next().value;
    if (kept.size > piecesKept && oldest !== undefined) kept.delete(oldest);
    return read;
  };

  return {
    size: blob.size,
    read(offset, length) {
      const end = Math.min(blob.size, offset + length);
      if (offset >= end) return new Uint8Array(0);
      const first = Math.floor(offset / pieceBytes);
      const last = Math.floor((end - 1) / pieceBytes);
      if (first === last) return piece(first).subarray(offset - first * pieceBytes, end - first * pieceBytes);
      const joined = new Uint8Array(end - offset);
      for (let order = first; order <= last; order += 1) {
        const start = order * pieceBytes;
        const from = Math.max(offset, start);
        const to = Math.min(end, start + pieceBytes);
        joined.set(piece(order).subarray(from - start, to - start), from - offset);
      }
      return joined;
    },
  };
}

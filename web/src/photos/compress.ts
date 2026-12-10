/**
 * Shrinks a photo in the browser before upload: at most 1600 px on the long edge, re-encoded as a
 * JPEG of at most about 500 KB, with metadata (including the GPS location) removed.
 */
export const MAX_EDGE = 1600;
const MAX_BYTES = 500 * 1024;
const QUALITIES = [0.85, 0.75, 0.65, 0.55, 0.45];

export interface Size {
  width: number;
  height: number;
}

/** Decodes and re-encodes images; the browser version uses a canvas. */
export interface Codec {
  decode(file: Blob): Promise<Size>;
  encode(size: Size, quality: number): Promise<Uint8Array>;
  /** Frees the decoded image; called once compressPhoto finishes, even after an error. */
  dispose?(): void;
}

export function fitWithin(size: Size, maxEdge: number): Size {
  const scale = Math.min(1, maxEdge / Math.max(size.width, size.height));
  const side = (n: number) => Math.max(1, Math.round(n * scale));
  return { width: side(size.width), height: side(size.height) };
}

const notJpeg = () => new Error('Not a valid JPEG');

/**
 * Removes every APP1 to APP15 segment, keeping the image itself. That covers EXIF (with the GPS
 * location) and XMP, and also APP2, the ICC colour profile: harmless for canvas output, which has
 * none, but a profile-dependent wide-gamut photo would shift colour if one were ever kept.
 */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw notJpeg();
  const kept: [number, number][] = [[0, 2]];
  let i = 2;
  for (;;) {
    if (bytes[i] !== 0xff) throw notJpeg();
    // Any number of 0xFF fill bytes may come before a marker.
    while (bytes[i + 1] === 0xff) i++;
    const marker = bytes[i + 1];
    // Standalone markers (TEM, RST0 to RST7) have no length.
    if (marker === 0x01 || (marker !== undefined && marker >= 0xd0 && marker <= 0xd7)) {
      kept.push([i, i + 2]);
      i += 2;
      continue;
    }
    // Start of scan: the compressed image data runs to the end, so keep the rest as it is.
    if (marker === 0xda || marker === 0xd9) break;
    const high = bytes[i + 2];
    const low = bytes[i + 3];
    if (marker === undefined || high === undefined || low === undefined) throw notJpeg();
    const length = (high << 8) | low;
    const end = i + 2 + length;
    if (length < 2 || end > bytes.length) throw notJpeg();
    if (marker < 0xe1 || marker > 0xef) kept.push([i, end]);
    i = end;
  }
  kept.push([i, bytes.length]);

  const out = new Uint8Array(kept.reduce((total, [start, end]) => total + end - start, 0));
  let offset = 0;
  for (const [start, end] of kept) {
    out.set(bytes.subarray(start, end), offset);
    offset += end - start;
  }
  return out;
}

export async function compressPhoto(file: Blob, codec: Codec): Promise<Blob> {
  try {
    const size = fitWithin(
      await codec.decode(file).catch(() => {
        throw new Error("This photo format isn't supported");
      }),
      MAX_EDGE,
    );
    for (const quality of QUALITIES) {
      const bytes = stripJpegMetadata(await codec.encode(size, quality));
      if (bytes.length <= MAX_BYTES) return new Blob([bytes], { type: 'image/jpeg' });
    }
    throw new Error('This photo is too large to upload, even after compressing it');
  } finally {
    codec.dispose?.();
  }
}

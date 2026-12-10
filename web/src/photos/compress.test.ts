import { describe, expect, it, vi } from 'vitest';
import { type Codec, MAX_EDGE, compressPhoto, fitWithin, stripJpegMetadata } from './compress';

// A minimal JPEG: start, a JFIF APP0, an EXIF APP1 (where GPS lives), image data, end.
const segment = (marker: number, payload: number[]) => [
  0xff,
  marker,
  (payload.length + 2) >> 8,
  (payload.length + 2) & 0xff,
  ...payload,
];
const jfif = segment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0x00]);
const exif = segment(0xe1, [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 1, 2, 3]);
const xmp = segment(0xe1, [0x68, 0x74, 0x74, 0x70, 9, 9]);
const quant = segment(0xdb, [0, 1, 2]);
const scan = [0xff, 0xda, 0x00, 0x04, 0x01, 0x02, 0x11, 0x22, 0xff, 0x00, 0x33];
const jpeg = (...parts: number[][]) => new Uint8Array([0xff, 0xd8, ...parts.flat(), 0xff, 0xd9]);

describe('fitWithin', () => {
  it('shrinks the long edge to the limit and keeps the shape', () => {
    expect(fitWithin({ width: 4032, height: 3024 }, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin({ width: 3024, height: 4032 }, 1600)).toEqual({ width: 1200, height: 1600 });
  });

  it('never enlarges a small photo', () => {
    expect(fitWithin({ width: 800, height: 600 }, 1600)).toEqual({ width: 800, height: 600 });
  });

  it('never rounds a side down to nothing for a long, thin photo', () => {
    expect(fitWithin({ width: 16000, height: 1 }, 1600)).toEqual({ width: 1600, height: 1 });
  });

  it('limits photos to 1600 px', () => {
    expect(MAX_EDGE).toBe(1600);
  });
});

describe('stripJpegMetadata', () => {
  it('removes EXIF and other APP1 to APP15 segments, which can hold the location', () => {
    const stripped = stripJpegMetadata(jpeg(jfif, exif, xmp, quant, scan));

    expect([...stripped]).toEqual([...jpeg(jfif, quant, scan)]);
  });

  it('skips fill bytes before a marker and keeps standalone markers', () => {
    const padded = jpeg([0xff, 0xff], exif, [0xff, 0x01], quant, scan);

    expect([...stripJpegMetadata(padded)]).toEqual([...jpeg([0xff, 0x01], quant, scan)]);
  });

  it('leaves a clean JPEG as it is', () => {
    const clean = jpeg(jfif, quant, scan);

    expect([...stripJpegMetadata(clean)]).toEqual([...clean]);
  });

  it.each([
    ['not a JPEG', new Uint8Array([0x89, 0x50, 0x4e, 0x47])],
    ['cut off mid-segment', new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x10, 1])],
    ['a segment without its marker', new Uint8Array([0xff, 0xd8, 0x12, 0x34])],
    ['a segment length under 2', new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x01, 0xff, 0xd9])],
  ])('refuses %s', (_name, bytes) => {
    expect(() => stripJpegMetadata(bytes)).toThrow(/JPEG/);
  });
});

describe('compressPhoto', () => {
  // A fake codec: the encoded size depends on the pixel count and the quality.
  const codec = (bytesPerPixelAtFull: number): Codec & { calls: number[] } => {
    const calls: number[] = [];
    return {
      calls,
      decode: () => Promise.resolve({ width: 4032, height: 3024 }),
      encode: (size, quality) => {
        calls.push(quality);
        const length = Math.round(size.width * size.height * bytesPerPixelAtFull * quality);
        // The bulk goes in the image data, after the start of scan, as in a real JPEG.
        const head = [0xff, 0xd8, ...jfif, ...exif, ...quant, ...scan];
        const bytes = new Uint8Array(head.length + length + 2).fill(7);
        bytes.set(head);
        bytes.set([0xff, 0xd9], bytes.length - 2);
        return Promise.resolve(bytes);
      },
    };
  };
  const file = new Blob([new Uint8Array(10)], { type: 'image/heic' });

  it('resizes to 1600 px and returns a JPEG without location data', async () => {
    const result = await compressPhoto(file, codec(0.2));

    expect(result.type).toBe('image/jpeg');
    expect(result.size).toBeLessThanOrEqual(500 * 1024);
    const bytes = new Uint8Array(await result.arrayBuffer());
    expect(bytes.indexOf(0xe1)).toBe(-1);
  });

  it('lowers the quality until the photo is at most 500 KB', async () => {
    const heavy = codec(0.5);
    const result = await compressPhoto(file, heavy);

    expect(result.size).toBeLessThanOrEqual(500 * 1024);
    expect(heavy.calls[0]).toBe(0.85);
    expect(heavy.calls.length).toBeGreaterThan(1);
  });

  it('keeps the first quality when it already fits', async () => {
    const light = codec(0.1);

    await compressPhoto(file, light);
    expect(light.calls).toEqual([0.85]);
  });

  it('gives up with a clear error if even the lowest quality is too big', async () => {
    await expect(compressPhoto(file, codec(10))).rejects.toThrow(/too large/);
  });
  it('explains when the browser cannot open the photo format', async () => {
    const unreadable = { ...codec(0.1), decode: () => Promise.reject(new DOMException('bad')) };

    await expect(compressPhoto(file, unreadable)).rejects.toThrow(
      "This photo format isn't supported",
    );
  });

  it('releases the decoded photo when it finishes, even after an error', async () => {
    const ok = { ...codec(0.1), dispose: vi.fn() };
    const failing = { ...codec(10), dispose: vi.fn() };

    await compressPhoto(file, ok);
    await expect(compressPhoto(file, failing)).rejects.toThrow();
    expect(ok.dispose).toHaveBeenCalledOnce();
    expect(failing.dispose).toHaveBeenCalledOnce();
  });
});

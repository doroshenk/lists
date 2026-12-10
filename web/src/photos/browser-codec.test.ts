// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserCodec } from './browser-codec';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const stubCanvas = (context: unknown) => {
  const drawn: unknown[] = [];
  const bitmap = { width: 4032, height: 3024, close: vi.fn() };
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(() => Promise.resolve(bitmap)),
  );
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return context === 'draw'
          ? {
              set fillStyle(value: string) {
                drawn.push(['fillStyle', value]);
              },
              fillRect: (...args: unknown[]) => drawn.push(['fillRect', ...args]),
              drawImage: (...args: unknown[]) => drawn.push(args),
            }
          : null;
      }
      convertToBlob(options: unknown) {
        drawn.push(options);
        return Promise.resolve(new Blob([new Uint8Array([1, 2, 3])]));
      }
    },
  );
  return { drawn, bitmap };
};

describe('browserCodec', () => {
  it('turns the photo upright, then draws it at the new size as a JPEG', async () => {
    const { drawn, bitmap } = stubCanvas('draw');
    const codec = browserCodec();

    expect(await codec.decode(new Blob())).toEqual({ width: 4032, height: 3024 });
    expect(createImageBitmap).toHaveBeenCalledWith(expect.any(Blob), {
      imageOrientation: 'from-image',
    });
    expect([...(await codec.encode({ width: 1600, height: 1200 }, 0.85))]).toEqual([1, 2, 3]);
    // JPEG has no transparency, so transparent pixels would turn black without a white base.
    expect(drawn).toEqual([
      ['fillStyle', '#fff'],
      ['fillRect', 0, 0, 1600, 1200],
      [bitmap, 0, 0, 1600, 1200],
      { type: 'image/jpeg', quality: 0.85 },
    ]);
  });

  it('must decode before it encodes', async () => {
    await expect(browserCodec().encode({ width: 1, height: 1 }, 0.85)).rejects.toThrow(/decode/);
  });

  it('says so when the browser cannot draw', async () => {
    stubCanvas(null);
    const codec = browserCodec();
    await codec.decode(new Blob());

    await expect(codec.encode({ width: 1, height: 1 }, 0.85)).rejects.toThrow(/cannot draw/);
  });

  it('releases the bitmap on dispose, and the old one when decoding again', async () => {
    const { bitmap } = stubCanvas('draw');
    const codec = browserCodec();
    await codec.decode(new Blob());
    await codec.decode(new Blob());
    expect(bitmap.close).toHaveBeenCalledOnce();

    codec.dispose();
    expect(bitmap.close).toHaveBeenCalledTimes(2);
  });

  it('falls back to a page canvas where OffscreenCanvas is missing (Safari before 16.4)', async () => {
    const { bitmap } = stubCanvas('draw');
    vi.stubGlobal('OffscreenCanvas', undefined);
    const drawImage = vi.fn();
    const fillRect = vi.fn();
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage, fillRect, fillStyle: '' }),
      toBlob: (done: (blob: Blob | null) => void, type: string, quality: number) => {
        expect([type, quality]).toEqual(['image/jpeg', 0.85]);
        done(new Blob([new Uint8Array([4, 5])]));
      },
    };
    vi.spyOn(document, 'createElement').mockReturnValue(canvas as unknown as HTMLCanvasElement);
    const codec = browserCodec();
    await codec.decode(new Blob());

    expect([...(await codec.encode({ width: 1600, height: 1200 }, 0.85))]).toEqual([4, 5]);
    expect([canvas.width, canvas.height]).toEqual([1600, 1200]);
    expect(fillRect).toHaveBeenCalledWith(0, 0, 1600, 1200);
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 1600, 1200);
  });

  it('says so when the page canvas cannot make a JPEG', async () => {
    stubCanvas('draw');
    vi.stubGlobal('OffscreenCanvas', undefined);
    const canvas = {
      getContext: () => ({ drawImage: vi.fn(), fillRect: vi.fn() }),
      toBlob: (done: (blob: Blob | null) => void) => {
        done(null);
      },
    };
    vi.spyOn(document, 'createElement').mockReturnValue(canvas as unknown as HTMLCanvasElement);
    const codec = browserCodec();
    await codec.decode(new Blob());

    await expect(codec.encode({ width: 1, height: 1 }, 0.85)).rejects.toThrow(/cannot draw/);
  });
});

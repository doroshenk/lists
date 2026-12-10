import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserCodec } from './browser-codec';

afterEach(() => {
  vi.unstubAllGlobals();
});

const stubCanvas = (context: unknown) => {
  const drawn: unknown[] = [];
  const bitmap = { width: 4032, height: 3024 };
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
        return context === 'draw' ? { drawImage: (...args: unknown[]) => drawn.push(args) } : null;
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
    expect(drawn).toEqual([[bitmap, 0, 0, 1600, 1200], { type: 'image/jpeg', quality: 0.85 }]);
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
});

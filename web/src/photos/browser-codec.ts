import type { Codec, Size } from './compress';

const cannotDraw = () => new Error('This browser cannot draw images');

/** JPEG has no transparency, so paint white first or transparent pixels turn black. */
function paint(
  context: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  bitmap: ImageBitmap,
  size: Size,
) {
  context.fillStyle = '#fff';
  context.fillRect(0, 0, size.width, size.height);
  context.drawImage(bitmap, 0, 0, size.width, size.height);
}

/** Draws the bitmap at the given size and returns it as JPEG bytes. */
async function toJpeg(bitmap: ImageBitmap, size: Size, quality: number): Promise<Uint8Array> {
  // OffscreenCanvas is missing in Safari before 16.4, so fall back to a page canvas there.
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(size.width, size.height);
    const context = canvas.getContext('2d');
    if (!context) throw cannotDraw();
    paint(context, bitmap, size);
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
    return new Uint8Array(await blob.arrayBuffer());
  }
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (!context) throw cannotDraw();
  paint(context, bitmap, size);
  const blob = await new Promise<Blob | null>((done) => {
    canvas.toBlob(done, 'image/jpeg', quality);
  });
  if (!blob) throw cannotDraw();
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * The real codec: decodes with the browser (turning the photo upright from its EXIF orientation)
 * and re-encodes through a canvas, which writes no metadata of its own. A decoded 12 MP photo
 * holds about 48 MB, so the bitmap is released on dispose and before decoding another.
 */
export function browserCodec(): Required<Codec> {
  let bitmap: ImageBitmap | undefined;
  return {
    async decode(file) {
      bitmap?.close();
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { width: bitmap.width, height: bitmap.height };
    },
    encode(size: Size, quality) {
      if (!bitmap) return Promise.reject(new Error('decode must run before encode'));
      return toJpeg(bitmap, size, quality);
    },
    dispose() {
      bitmap?.close();
      bitmap = undefined;
    },
  };
}

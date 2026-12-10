import type { Codec, Size } from './compress';

/**
 * The real codec: decodes with the browser (turning the photo upright from its EXIF orientation)
 * and re-encodes through a canvas, which writes no metadata of its own.
 */
export function browserCodec(): Codec {
  let bitmap: ImageBitmap | undefined;
  return {
    async decode(file) {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { width: bitmap.width, height: bitmap.height };
    },
    async encode(size: Size, quality) {
      if (!bitmap) throw new Error('decode must run before encode');
      const canvas = new OffscreenCanvas(size.width, size.height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('This browser cannot draw images');
      context.drawImage(bitmap, 0, 0, size.width, size.height);
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
      return new Uint8Array(await blob.arrayBuffer());
    },
  };
}

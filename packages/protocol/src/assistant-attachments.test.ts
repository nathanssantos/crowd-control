import { describe, expect, it } from 'vitest';
import {
  attachedImageRoute,
  attachedImageSchema,
  isAttachedImageType,
} from './assistant-attachments.ts';

describe('the images attached on a face', () => {
  it('only PNG, JPEG, GIF and WebP are kinds of attached image', () => {
    expect(
      ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].every((type) =>
        isAttachedImageType(type),
      ),
    ).toBe(true);
    expect(isAttachedImageType('image/tiff')).toBe(false);
    expect(isAttachedImageType('application/pdf')).toBe(false);
  });

  it('the address of one attached image escapes its id', () => {
    expect(attachedImageRoute('a/b')).toBe('/api/assistant/attachments/a%2Fb');
  });

  it('an attached image says its kind and size, never where it is kept', () => {
    const parsed = attachedImageSchema.parse({
      id: 'image-1',
      mediaType: 'image/png',
      bytes: 120,
      path: '/data/pasted-images/image-1.png',
    });
    expect(parsed).toEqual({ id: 'image-1', mediaType: 'image/png', bytes: 120 });
  });
});

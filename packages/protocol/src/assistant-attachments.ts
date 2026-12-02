import { z } from 'zod';

export const ASSISTANT_ATTACHMENTS_ROUTE = '/api/assistant/attachments';
export const ATTACHED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;
export type AttachedImageType = (typeof ATTACHED_IMAGE_TYPES)[number];
export const MOST_ATTACHED_IMAGES = 5;
export const LARGEST_ATTACHED_IMAGE_BYTES = 5 * 1000 * 1000; // 5 MB
export const ATTACHMENT_REFUSALS = [
  'not_an_image',
  'too_large',
  'too_many',
  'not_here',
  'unavailable',
] as const;
export type AttachmentRefusal = (typeof ATTACHMENT_REFUSALS)[number];

export const attachedImageSchema = z.object({
  id: z.string().min(1),
  mediaType: z.enum(ATTACHED_IMAGE_TYPES),
  bytes: z.number().int().positive(),
});
export type AttachedImage = z.infer<typeof attachedImageSchema>;

export const attachedImageResponseSchema = z.object({ attachment: attachedImageSchema });

export function attachedImageRoute(imageId: string): string {
  return `${ASSISTANT_ATTACHMENTS_ROUTE}/${encodeURIComponent(imageId)}`;
}

export function isAttachedImageType(value: string): value is AttachedImageType {
  return (ATTACHED_IMAGE_TYPES as readonly string[]).includes(value);
}

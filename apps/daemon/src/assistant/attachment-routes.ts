import {
  ASSISTANT_ATTACHMENTS_ROUTE,
  type AttachmentRefusal,
  type ErrorResponse,
  FACE_FOLDER_PARAMETER,
  LARGEST_ATTACHED_IMAGE_BYTES,
} from '@crowd-control/protocol';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AttachOutcome } from './attached-images.ts';

const IMAGE_CONTENT = /^image\//u;
const ROOM_FOR_A_REFUSAL = 2;
const NO_SUCH_IMAGE = 'There is no such image attached to this face.';

const faceQuerySchema = z.object({ [FACE_FOLDER_PARAMETER]: z.string().min(1).optional() });

const REFUSALS: Record<AttachmentRefusal, { status: number; message: string }> = {
  not_an_image: { status: 415, message: 'Only PNG, JPEG, GIF and WebP images can be attached.' },
  too_large: { status: 413, message: 'The image is larger than the limit for one attachment.' },
  too_many: { status: 409, message: 'This request already has as many images as it takes.' },
  not_here: { status: 409, message: 'This conversation does not take images.' },
  unavailable: { status: 409, message: 'Attaching images is not available on this service.' },
};

export interface AttachmentPort {
  attachImage: (bytes: Buffer, folder?: string) => AttachOutcome;
  removeImage: (imageId: string, folder?: string) => boolean;
}

interface OfImage {
  Params: { imageId: string };
}

function folderOf(query: unknown): string | undefined {
  return faceQuerySchema.parse(query)[FACE_FOLDER_PARAMETER];
}

export function registerAttachmentRoutes(server: FastifyInstance, port: AttachmentPort): void {
  void server.register((scope) => {
    scope.addContentTypeParser(
      IMAGE_CONTENT,
      { parseAs: 'buffer', bodyLimit: LARGEST_ATTACHED_IMAGE_BYTES * ROOM_FOR_A_REFUSAL },
      (_request: FastifyRequest, body: Buffer) => Promise.resolve(body),
    );

    scope.post(ASSISTANT_ATTACHMENTS_ROUTE, async (request, reply) => {
      const bytes = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
      const outcome = port.attachImage(bytes, folderOf(request.query));
      if ('attached' in outcome) return reply.code(201).send({ attachment: outcome.attached });
      const { status, message } = REFUSALS[outcome.refused];
      const body: ErrorResponse = { error: outcome.refused, message };
      return reply.code(status).send(body);
    });

    scope.delete<OfImage>(`${ASSISTANT_ATTACHMENTS_ROUTE}/:imageId`, async (request, reply) => {
      if (port.removeImage(request.params.imageId, folderOf(request.query))) {
        return reply.code(204).send();
      }
      const body: ErrorResponse = { error: 'not_found', message: NO_SUCH_IMAGE };
      return reply.code(404).send(body);
    });
    return Promise.resolve();
  });
}

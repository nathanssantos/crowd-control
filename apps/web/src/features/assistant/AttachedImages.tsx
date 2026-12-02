import type { AttachedImage } from '@crowd-control/protocol';
import { AttachedImageIcon, CloseIcon, cx, IconButton, Tooltip } from '@crowd-control/ui';
import { useEffect, useState } from 'react';
import { messages } from '../../messages.ts';
import { ICON_HALO, tooltipPropsOf } from './circleRow.ts';
import type { Refused } from './useImageAttachments.ts';

const words = messages.assistant;
export const CIRCLE_REFUSAL_SHOWN_MS = 4000;

function Announcement({ count }: { count: number }) {
  return (
    <p aria-live="polite" className="sr-only">
      {count === 0 ? '' : words.imagesAttached(count)}
    </p>
  );
}

export function AttachedImagesRow({
  images,
  onRemove,
}: {
  images: readonly AttachedImage[];
  onRemove: (imageId: string) => void;
}) {
  return (
    <>
      <Announcement count={images.length} />
      {images.length === 0 ? null : (
        <ul
          aria-label={words.attachedImages}
          data-attached-images=""
          className="flex flex-wrap items-center justify-center gap-1"
        >
          {images.map((image) => (
            <li
              key={image.id}
              className="inline-flex items-center gap-1 rounded-full bg-surface py-0.5 pr-0.5 pl-2 text-xs font-medium text-ink"
            >
              <AttachedImageIcon size="small" />
              <span className="whitespace-nowrap">{words.attachedImage(image)}</span>
              <IconButton
                label={words.removeImage(image)}
                {...tooltipPropsOf(undefined, words.tooltips.removeImage)}
                size="xs"
                onClick={() => {
                  onRemove(image.id);
                }}
              >
                <CloseIcon size="small" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function useBrieflyShown(refused: Refused | null): Refused | null {
  const [expired, setExpired] = useState<number | null>(null);
  useEffect(() => {
    if (refused === null) return undefined;
    const timer = setTimeout(() => {
      setExpired(refused.time);
    }, CIRCLE_REFUSAL_SHOWN_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [refused]);
  return refused !== null && refused.time !== expired ? refused : null;
}

const CIRCLE_PLACE = 'absolute top-[36%] flex max-w-[70%] items-center justify-center';

function CircleChip({
  images,
  onRemove,
}: {
  images: readonly AttachedImage[];
  onRemove: (imageId: string) => void;
}) {
  const last = images.at(-1);
  if (last === undefined) return null;
  return (
    <div
      data-window-no-drag=""
      data-attached-images=""
      className={cx(CIRCLE_PLACE, 'gap-0.5 text-xs font-medium text-ink', ICON_HALO)}
    >
      <Tooltip content={words.tooltips.attachedImage} side="bottom" fitsWindow>
        <span
          role="img"
          aria-label={words.imagesAttached(images.length)}
          className="inline-flex items-center gap-0.5"
        >
          <AttachedImageIcon size="small" />
          <span aria-hidden="true">{images.length}</span>
        </span>
      </Tooltip>
      <IconButton
        label={words.removeLastImage}
        {...tooltipPropsOf('top', words.tooltips.removeImage)}
        size="xs"
        onClick={() => {
          onRemove(last.id);
        }}
      >
        <CloseIcon size="small" />
      </IconButton>
    </div>
  );
}

export function AttachedImagesInTheCircle({
  images,
  refused,
  onRemove,
}: {
  images: readonly AttachedImage[];
  refused: Refused | null;
  onRemove: (imageId: string) => void;
}) {
  const refusal = useBrieflyShown(refused);
  return (
    <>
      <Announcement count={images.length} />
      {refusal === null ? (
        <CircleChip images={images} onRemove={onRemove} />
      ) : (
        <p
          role="status"
          data-attachment-refusal=""
          className={cx(CIRCLE_PLACE, 'line-clamp-2 text-center text-xs font-medium text-ink')}
        >
          {words.imageRefusals[refusal.refusal]}
        </p>
      )}
    </>
  );
}

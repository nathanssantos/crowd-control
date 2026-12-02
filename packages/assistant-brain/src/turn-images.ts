import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';

export interface TurnImageData {
  mediaType: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';
  base64: string;
}

type UserContent = Exclude<SDKUserMessage['message']['content'], string>;

export function userContentOf(text: string, images: readonly TurnImageData[]): UserContent {
  return [
    ...images.map((image) => ({
      type: 'image' as const,
      source: { type: 'base64' as const, media_type: image.mediaType, data: image.base64 },
    })),
    { type: 'text' as const, text },
  ];
}

import { MAX_ATTACHMENT_BYTES } from '@crowd-control/protocol';

export const PNG_BASE64 = 'iVBORw0KGgo=';

export function pngFile(name = 'print.png'): File {
  const bytes = Uint8Array.from(atob(PNG_BASE64), (character) => character.charCodeAt(0));
  return new File([bytes], name, { type: 'image/png' });
}

export function oversizedPngFile(): File {
  const file = pngFile('huge.png');
  Object.defineProperty(file, 'size', { value: MAX_ATTACHMENT_BYTES + 1 });
  return file;
}

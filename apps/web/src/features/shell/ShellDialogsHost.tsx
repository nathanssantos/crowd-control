import type { ShellDialogsProps } from './shellDialog.ts';
import { shellDialogs } from './shellDialogsLoader.ts';

export function ShellDialogsHost(props: ShellDialogsProps) {
  const render = shellDialogs.useValue();
  return render === null ? null : render(props);
}

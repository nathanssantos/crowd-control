import { lazyValue } from '../../lib/lazyValue.ts';

export const settingsForm = lazyValue(() =>
  import('./renderSettingsForm.ts').then((module) => module.renderSettingsForm),
);

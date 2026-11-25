import { guideLayer } from './guideLayerLoader.ts';
import type { GuideRunner } from './useGuideRunner.ts';

export function GuideLayerHost({ runner }: { runner: GuideRunner }) {
  const render = guideLayer.useValue();
  return render === null ? null : render(runner);
}

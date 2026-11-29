import {
  FASTEST_SPEECH_RATE,
  SLOWEST_SPEECH_RATE,
  SPEECH_RATE_STEP,
} from '@crowd-control/protocol';
import { cx, Slider } from '@crowd-control/ui';
import { useState } from 'react';
import { messages } from '../../messages.ts';

const words = messages.assistant;
const HUNDREDTHS = 100;

export function SpeechRateSlider({
  rate,
  saving,
  onSave,
  className,
}: {
  rate: number;
  saving: boolean;
  onSave: (rate: number) => void;
  className?: string;
}) {
  const [moving, setMoving] = useState<number | null>(null);
  const hundredths = moving ?? Math.round(rate * HUNDREDTHS);
  return (
    <div className={cx('flex min-w-0 flex-col gap-1', className)}>
      <Slider
        size="sm"
        label={words.speechRate}
        value={hundredths}
        valueText={words.speechRateValue(hundredths / HUNDREDTHS)}
        min={Math.round(SLOWEST_SPEECH_RATE * HUNDREDTHS)}
        max={Math.round(FASTEST_SPEECH_RATE * HUNDREDTHS)}
        step={Math.round(SPEECH_RATE_STEP * HUNDREDTHS)}
        disabled={saving}
        onValueChange={setMoving}
        onValueCommit={(value) => {
          setMoving(null);
          onSave(value / HUNDREDTHS);
        }}
      />
      <p className="text-xs text-ink-muted">{words.speechRateHint}</p>
    </div>
  );
}

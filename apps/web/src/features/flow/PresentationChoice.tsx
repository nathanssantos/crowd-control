import { SegmentedRadio } from '@crowd-control/ui';
import { messages } from '../../messages.ts';
import { type FlowPresentation, isFlowPresentation } from './presentation.ts';

export interface PresentationChoiceProps {
  value: FlowPresentation;
  onChange: (presentation: FlowPresentation) => void;
}

export function PresentationChoice({ value, onChange }: PresentationChoiceProps) {
  return (
    <SegmentedRadio
      label={messages.flow.presentation}
      labelHidden
      value={value}
      segments={[
        { value: 'graph', label: messages.flow.graph },
        { value: 'list', label: messages.flow.list },
      ]}
      onValueChange={(picked) => {
        if (isFlowPresentation(picked)) onChange(picked);
      }}
    />
  );
}

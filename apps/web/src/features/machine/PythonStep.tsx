import type { MachineCheck } from '@crowd-control/protocol';
import { Banner, RadioGroup, RadioOption, WarningIcon } from '@crowd-control/ui';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { useOnceAtATime } from '../setup/steps/useOnceAtATime.ts';

const words = messages.machine;

export interface PythonStepProps {
  python: MachineCheck['python'];
  onChosen: () => Promise<void>;
}

export function PythonStep({ python, onChosen }: PythonStepProps) {
  const client = useApiClient();
  const choosing = useOnceAtATime();
  const supported = python.candidates.filter((candidate) => candidate.supported);
  const tooOld = python.candidates.filter((candidate) => !candidate.supported);
  return (
    <>
      {python.found === null ? (
        <Banner tone="neutral" icon={<WarningIcon active />}>
          {words.pythonNotFound(python.inUse)}
        </Banner>
      ) : null}
      <RadioGroup
        label={words.pythonInUse}
        value={python.found?.path ?? ''}
        disabled={choosing.busy}
        onValueChange={(path) => {
          choosing.run(async () => {
            await client.choosePython(path);
            await onChosen();
          });
        }}
      >
        {supported.map((candidate) => (
          <RadioOption
            key={candidate.path}
            value={candidate.path}
            label={words.python(candidate.version)}
            description={candidate.path}
          />
        ))}
      </RadioGroup>
      {tooOld.map((candidate) => (
        <p key={candidate.path} className="text-dense wrap-break-word text-ink-muted">
          {words.python(candidate.version)}, {words.pythonTooOld}:{' '}
          <span className="font-mono text-xs">{candidate.path}</span>
        </p>
      ))}
      <p className="text-xs text-pretty text-ink-muted">{words.pythonHint}</p>
      {choosing.failure === null ? null : (
        <FailureNotice summary={words.pythonFailed} error={choosing.failure} />
      )}
    </>
  );
}

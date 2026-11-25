import { Button, TerminalIcon } from '@crowd-control/ui';
import { Link } from 'react-router';
import { prepareForGuide } from '../../guides/signals.ts';
import { messages } from '../../messages.ts';
import { observationPath } from '../fleet/fleetPaths.ts';

export function ObservationLink() {
  return (
    <Button asChild className="self-start">
      <Link
        to={observationPath()}
        onClick={() => {
          prepareForGuide('close-settings');
        }}
      >
        <TerminalIcon size="button" />
        {messages.observation.open}
      </Link>
    </Button>
  );
}

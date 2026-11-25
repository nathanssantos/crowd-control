import {
  IconButton,
  Menu,
  MenuItem,
  MenuNote,
  MenuSeparator,
  MoreIcon,
  MoveIcon,
  DetailsIcon,
} from '@crowd-control/ui';
import { useNavigate } from 'react-router';
import { messages } from '../../messages.ts';
import { ACTION_ICONS, type ActionSubject, type CardAction } from './workActions.ts';
import { workItemPath } from './workViews.ts';

const words = messages.board;

export interface CardMenuProps {
  projectId: string;
  subject: ActionSubject;
  actions: CardAction[];
  destinations: string[];
  onMove: () => void;
  withDetails?: boolean;
}

export function CardMenu({
  projectId,
  subject,
  actions,
  destinations,
  onMove,
  withDetails = true,
}: CardMenuProps) {
  const navigate = useNavigate();
  return (
    <Menu
      heading={subject.key}
      namedByHeading
      trigger={
        <IconButton label={words.menu(subject.key)} size="sm" className="max-shell:size-11">
          <MoreIcon />
        </IconButton>
      }
    >
      {actions.map((action) => {
        const Icon = ACTION_ICONS[action.icon];
        return (
          <MenuItem
            key={action.label}
            title={action.label}
            leading={<Icon />}
            onSelect={() => {
              action.start(subject);
            }}
          />
        );
      })}
      <MenuSeparator />
      {destinations.length === 0 ? (
        <MenuNote>{words.nowhereToGo}</MenuNote>
      ) : (
        <MenuItem title={words.moveTo} leading={<MoveIcon />} onSelect={onMove} />
      )}
      {withDetails ? (
        <MenuItem
          title={words.details}
          leading={<DetailsIcon />}
          onSelect={() => {
            void navigate(workItemPath(projectId, subject.key));
          }}
        />
      ) : null}
    </Menu>
  );
}

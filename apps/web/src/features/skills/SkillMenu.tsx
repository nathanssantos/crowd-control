import { Badge, cx } from '@crowd-control/ui';
import { messages } from '../../messages.ts';
import type { SkillMenuState } from './useSkillMenu.ts';

export interface SkillMenuProps {
  menu: SkillMenuState;
  placement: 'above' | 'below';
}

export function SkillMenu({ menu, placement }: SkillMenuProps) {
  if (!menu.open) return null;
  return (
    <ul
      id={menu.listboxId}
      role="listbox"
      aria-label={messages.skills.listLabel}
      className={cx(
        'absolute inset-x-0 z-20 flex max-h-64 flex-col overflow-y-auto rounded-md border border-line',
        'bg-overlay p-1 shadow-lg',
        placement === 'above' ? 'bottom-full mb-1' : 'top-full mt-1',
      )}
    >
      {menu.options.map((skill, index) => (
        <li
          key={skill.name}
          id={menu.optionId(index)}
          role="option"
          aria-selected={index === menu.activeIndex}
          onMouseDown={(event) => {
            event.preventDefault();
            menu.pick(skill);
          }}
          className={cx(
            'flex cursor-pointer flex-col gap-0.5 rounded-sm px-2.5 py-1.5 text-sm max-shell:min-h-11',
            index === menu.activeIndex ? 'bg-accent-soft text-accent-ink' : 'hover:bg-raised',
          )}
        >
          <span className="flex items-center gap-2">
            <span className="font-mono text-dense font-medium">/{skill.name}</span>
            <Badge>
              {skill.source === 'project' ? messages.skills.project : messages.skills.personal}
            </Badge>
          </span>
          <span className="line-clamp-1 text-xs opacity-80">{skill.description}</span>
        </li>
      ))}
    </ul>
  );
}

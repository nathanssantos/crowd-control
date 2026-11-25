import type { SkillEntry } from '@crowd-control/protocol';
import { useQuery } from '@tanstack/react-query';
import { type KeyboardEvent, useId, useState } from 'react';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { useApiClient } from '../../panelContext.ts';
import { skillCommand, skillsMatching, typedSkillPrefix } from './skillMenu.ts';

export interface SkillMenuState {
  open: boolean;
  options: SkillEntry[];
  activeIndex: number;
  listboxId: string;
  optionId: (index: number) => string;
  fieldProps: {
    'aria-autocomplete': 'list';
    'aria-haspopup': 'listbox';
    'aria-controls'?: string;
    'aria-activedescendant'?: string;
  };
  handleKey: (event: KeyboardEvent) => boolean;
  pick: (skill: SkillEntry) => void;
  dismiss: () => void;
}

export interface SkillMenuOptions {
  projectId: string;
  text: string;
  onText: (text: string) => void;
}

export function useSkillMenu({ projectId, text, onText }: SkillMenuOptions): SkillMenuState {
  const client = useApiClient();
  const listboxId = useId();
  const prefix = typedSkillPrefix(text);
  const [dismissedText, setDismissedText] = useState<string | null>(null);
  const [active, setActive] = useState({ forPrefix: '', index: 0 });
  const wanted = prefix !== null && projectId !== '';
  const skills = useQuery({
    queryKey: ['skills', projectId],
    queryFn: () => client.skills(projectId),
    enabled: wanted,
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  const options = wanted && skills.data ? skillsMatching(skills.data, prefix) : [];
  const open = options.length > 0 && dismissedText !== text;
  const activeIndex = active.forPrefix === prefix ? Math.min(active.index, options.length - 1) : 0;
  const optionId = (index: number) => `${listboxId}-option-${index}`;

  const pick = (skill: SkillEntry) => {
    onText(skillCommand(skill));
  };
  const dismiss = () => {
    setDismissedText(text);
  };
  const move = (step: number) => {
    const next = (activeIndex + step + options.length) % options.length;
    setActive({ forPrefix: prefix ?? '', index: next });
  };

  const handleKey = (event: KeyboardEvent): boolean => {
    if (!open || event.nativeEvent.isComposing) return false;
    const chosen = options[activeIndex];
    if (event.key === 'ArrowDown') move(1);
    else if (event.key === 'ArrowUp') move(-1);
    else if ((event.key === 'Enter' || event.key === 'Tab') && chosen) pick(chosen);
    else if (event.key === 'Escape') dismiss();
    else return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  };

  return {
    open,
    options,
    activeIndex,
    listboxId,
    optionId,
    fieldProps: {
      'aria-autocomplete': 'list',
      'aria-haspopup': 'listbox',
      ...(open
        ? { 'aria-controls': listboxId, 'aria-activedescendant': optionId(activeIndex) }
        : {}),
    },
    handleKey,
    pick,
    dismiss,
  };
}

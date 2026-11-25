import { createElement, type ReactNode } from 'react';
import { SettingsForm } from './SettingsForm.tsx';

export function renderSettingsForm(): ReactNode {
  return createElement(SettingsForm);
}

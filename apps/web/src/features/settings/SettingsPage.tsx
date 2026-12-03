import {
  DEFAULT_ACCOUNT_SWITCHING,
  DEFAULT_SOURCE_WATCH_MINUTES,
  FEATURES,
  featureIsOn,
  type WorkspaceSettings,
} from '@crowd-control/protocol';
import { effectiveAssistantSettings } from '@crowd-control/core';
import { Banner, Checkbox, Select, Switch, WarningIcon } from '@crowd-control/ui';
import { type ReactNode, useId } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';
import { AssistantSettings } from './AssistantSettings.tsx';
import { TestAlertButton } from './TestAlertButton.tsx';
import {
  useSaveSettings,
  withChosenAssistant,
  withChosenWorkspaceFields,
} from './useSaveSettings.ts';

const words = messages.settings;
const SOURCE_WATCH_MINUTES = [5, 10, 30, 60, 0];
const WHOLE = 100;
const THRESHOLDS = [0.75, 0.8, 0.85, 0.9, 0.95];

function inPercent(threshold: number): string {
  return String(Math.round(threshold * WHOLE));
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="text-xs font-semibold tracking-label text-ink-muted uppercase">
        {title}
      </h2>
      {children}
    </section>
  );
}

type Saver = ReturnType<typeof useSaveSettings>;

interface SettingsSectionProps {
  settings: WorkspaceSettings;
  saver: Saver;
}

function FeaturesSection({ settings, saver }: SettingsSectionProps) {
  return (
    <Section title={words.featuresTitle}>
      {FEATURES.map((feature) => (
        <Switch
          key={feature}
          size="sm"
          label={words.features[feature].label}
          description={words.features[feature].description}
          checked={featureIsOn(settings, feature)}
          disabled={saver.saving}
          onCheckedChange={(on) => {
            saver.save({ features: { [feature]: on } });
          }}
        />
      ))}
      <p className="text-xs text-pretty text-ink-muted">{words.featuresNote}</p>
    </Section>
  );
}

function AlertsSection({ settings, saver }: SettingsSectionProps) {
  return (
    <Section title={words.alertsTitle}>
      <Checkbox
        label={words.alertsToggle}
        description={words.alertsToggleDescription}
        checked={settings.alertsEnabled}
        disabled={saver.saving}
        onCheckedChange={(alertsEnabled) => {
          saver.save({ alertsEnabled });
        }}
      />
      <TestAlertButton />
    </Section>
  );
}

function WatchSection({ settings, saver }: SettingsSectionProps) {
  return (
    <Section title={words.watchLabel}>
      <Select
        size="sm"
        label={words.watchLabel}
        labelHidden
        value={String(settings.sourceWatchMinutes ?? DEFAULT_SOURCE_WATCH_MINUTES)}
        disabled={saver.saving}
        options={SOURCE_WATCH_MINUTES.map((minutes) => ({
          value: String(minutes),
          label: words.watchEvery(minutes),
        }))}
        onValueChange={(value) => {
          saver.save({ sourceWatchMinutes: Number(value) });
        }}
      />
      <p className="text-xs text-pretty text-ink-muted">{words.watchNote}</p>
    </Section>
  );
}

function SwitchingSection({ settings, saver }: SettingsSectionProps) {
  const switching = settings.accountSwitching ?? DEFAULT_ACCOUNT_SWITCHING;
  return (
    <Section title={words.switching}>
      <Switch
        size="sm"
        label={words.switchAlone}
        checked={switching.automatic}
        disabled={saver.saving}
        onCheckedChange={(automatic) => {
          saver.save({ accountSwitching: { ...switching, automatic } });
        }}
      />
      <Select
        size="sm"
        label={words.threshold}
        value={inPercent(switching.sessionThreshold)}
        disabled={!switching.automatic || saver.saving}
        options={THRESHOLDS.map((threshold) => ({
          value: inPercent(threshold),
          label: words.percent(Math.round(threshold * WHOLE)),
        }))}
        onValueChange={(value) => {
          saver.save({
            accountSwitching: { ...switching, sessionThreshold: Number(value) / WHOLE },
          });
        }}
      />
      <Banner tone="neutral" icon={<WarningIcon />}>
        {words.cautionTerms}
      </Banner>
    </Section>
  );
}

export function SettingsPage() {
  const storedSettings = usePanelStore((state) => state.workspace.settings);
  const projects = usePanelStore((state) => state.workspace.projects);
  const storedAssistant = usePanelStore((state) => effectiveAssistantSettings(state.workspace));
  const saver = useSaveSettings();
  const settings = withChosenWorkspaceFields(storedSettings, saver.chosen);
  const assistant = withChosenAssistant(storedAssistant, saver.chosen);
  useDocumentTitle(words.title);

  return (
    <div className="relative h-full overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6">
        <h1 className="text-sm font-semibold tracking-title">{words.title}</h1>
        <FeaturesSection settings={settings} saver={saver} />
        <AlertsSection settings={settings} saver={saver} />
        <WatchSection settings={settings} saver={saver} />
        <SwitchingSection settings={settings} saver={saver} />
        <Section title={words.assistantTitle}>
          <AssistantSettings
            settings={assistant}
            projects={Object.values(projects)}
            saving={saver.saving}
            save={(assistant) => {
              saver.save({ assistant });
            }}
          />
        </Section>
        {saver.failed ? <FailureNotice summary={words.saveFailed} error={saver.error} /> : null}
      </div>
    </div>
  );
}

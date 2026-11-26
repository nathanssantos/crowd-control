import {
  DEFAULT_SOURCE_WATCH_MINUTES,
  type EngineChoice,
  type EngineProfileName,
  engineProfileNameSchema,
  permissionModeSchema,
} from '@crowd-control/protocol';
import { Button, Checkbox, RadioGroup, RadioOption, Select } from '@crowd-control/ui';
import { type ReactNode, use, useId } from 'react';
import { Link } from 'react-router';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { signalGuide } from '../../guides/signals.ts';
import { engineSummary, PROFILE_NAMES } from '../../lib/engine.ts';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';
import { EngineChoiceFields } from '../engine/EngineChoiceFields.tsx';
import { MachineLimitSetting } from '../fleet/MachineLimitSetting.tsx';
import { ObservationLink } from '../observation/ObservationLink.tsx';
import { useKnownModels } from '../../lib/useKnownModels.ts';
import { MACHINE_PATH } from '../setup/setupPath.ts';
import { ShellActionsContext } from '../shell/shellActions.ts';
import { TestAlertButton } from './TestAlertButton.tsx';
import { useSaveSettings } from './useSaveSettings.ts';

const SOURCE_WATCH_MINUTES = [5, 10, 30, 60, 0];

const PERMISSION_MODE_OPTIONS = permissionModeSchema.options.map((mode) => ({
  value: mode,
  label: messages.permissionModes[mode],
}));

function Section({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h3 id={headingId} className="text-xs font-semibold tracking-label text-ink-muted uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

export function SettingsForm() {
  const settings = usePanelStore((state) => state.workspace.settings);
  const models = useKnownModels();
  const shell = use(ShellActionsContext);
  const saver = useSaveSettings((body) => {
    if (body.defaultPermissionMode !== undefined) signalGuide('default-mode-changed');
  });

  const saveProfile = (name: EngineProfileName, choice: EngineChoice) => {
    saver.save({ profiles: { ...settings.profiles, [name]: choice } });
  };

  return (
    <>
      <div data-tour="default-mode" className="flex flex-col gap-2">
        <Select
          label={messages.settings.defaultMode}
          value={settings.defaultPermissionMode}
          options={PERMISSION_MODE_OPTIONS}
          disabled={saver.saving}
          onValueChange={(value) => {
            const mode = permissionModeSchema.safeParse(value);
            if (mode.success) saver.save({ defaultPermissionMode: mode.data });
          }}
        />
        <p className="text-xs text-ink-muted">{messages.settings.defaultModeHint}</p>
        <dl className="flex flex-col gap-1.5 text-xs text-ink-muted">
          {permissionModeSchema.options.map((mode) => (
            <div key={mode}>
              <dt className="inline font-medium text-ink">{messages.permissionModes[mode]}: </dt>
              <dd className="inline text-pretty">{messages.settings.modeDescriptions[mode]}</dd>
            </div>
          ))}
        </dl>
      </div>
      <Checkbox
        label={messages.guided.setting}
        description={messages.guided.settingDescription}
        checked={settings.interfaceMode === 'guided'}
        disabled={saver.saving}
        onCheckedChange={(guided) => {
          saver.save({ interfaceMode: guided ? 'guided' : 'full' });
        }}
      />
      <Section title={messages.settings.alertsTitle}>
        <Checkbox
          label={messages.settings.alertsToggle}
          description={messages.settings.alertsToggleDescription}
          checked={settings.alertsEnabled}
          disabled={saver.saving}
          onCheckedChange={(alertsEnabled) => {
            saver.save({ alertsEnabled });
          }}
        />
        <TestAlertButton />
      </Section>
      <Section title={messages.settings.profilesTitle}>
        <p className="text-xs text-pretty text-ink-muted">{messages.settings.profilesHelp}</p>
        {PROFILE_NAMES.map((name) => (
          <div key={name} className="flex flex-col gap-1.5">
            <p className="text-sm font-medium">{messages.settings.profileNames[name]}</p>
            <EngineChoiceFields
              models={models}
              value={settings.profiles[name]}
              modelLabel={messages.settings.profileModel(messages.settings.profileNames[name])}
              effortLabel={messages.settings.profileEffort(messages.settings.profileNames[name])}
              disabled={saver.saving}
              onChange={(choice) => {
                saveProfile(name, choice);
              }}
            />
          </div>
        ))}
        <RadioGroup
          label={messages.settings.defaultProfile}
          value={settings.defaultProfile}
          disabled={saver.saving}
          onValueChange={(value) => {
            const profile = engineProfileNameSchema.safeParse(value);
            if (profile.success) saver.save({ defaultProfile: profile.data });
          }}
        >
          {PROFILE_NAMES.map((name) => (
            <RadioOption
              key={name}
              value={name}
              label={messages.settings.profileNames[name]}
              description={engineSummary(settings.profiles[name])}
            />
          ))}
        </RadioGroup>
        <p className="text-xs text-pretty text-ink-muted">{messages.settings.profilesSubagents}</p>
      </Section>
      <Section title={messages.pendings.watchLabel}>
        <Select
          label={messages.pendings.watchLabel}
          labelHidden
          value={String(settings.sourceWatchMinutes ?? DEFAULT_SOURCE_WATCH_MINUTES)}
          disabled={saver.saving}
          options={SOURCE_WATCH_MINUTES.map((minutes) => ({
            value: String(minutes),
            label: messages.pendings.watchEvery(minutes),
          }))}
          onValueChange={(value) => {
            saver.save({ sourceWatchMinutes: Number(value) });
          }}
        />
        <p className="text-xs text-pretty text-ink-muted">{messages.pendings.watchNote}</p>
      </Section>
      <Section title={messages.fleet.limitTitle}>
        <MachineLimitSetting />
      </Section>
      {saver.failed ? (
        <FailureNotice summary={messages.settings.saveFailed} error={saver.error} />
      ) : null}
      {shell === null ? null : <ObservationLink />}
      {shell === null ? null : (
        <div className="flex flex-wrap gap-2">
          <Button
            data-tour="accounts-open"
            onClick={() => {
              shell.openAccounts();
            }}
          >
            {messages.accounts.open}
          </Button>
          <Button asChild>
            <Link to={MACHINE_PATH}>{messages.machine.open}</Link>
          </Button>
        </div>
      )}
    </>
  );
}

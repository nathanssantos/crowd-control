import { createDesktop, type Desktop } from './desktop.ts';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { AssistantHelper, type HelperLaunch } from '@crowd-control/assistant-helper-client';
import type { RuntimeClock } from '@crowd-control/assistant-runtime';
import {
  createPipelineCore,
  type Hotkey,
  type PipelineLogger,
  type PipelineSettings,
  type VoicePipelineController,
} from './core.ts';
import { VoiceProcessClient } from './voiceProcess.ts';

export type PipelineUnavailableReason =
  'helper_missing' | 'voice_environment_missing' | 'models_missing' | 'start_failed';

export type HelperChoice =
  | { mode: 'app' }
  | { mode: 'child'; binary: string }
  | { mode: 'test'; binary: string; captureFile?: string; playbackSink?: string };

export interface VoicePipelineOptions {
  repository: string;
  dataDirectory: string;
  settings: () => PipelineSettings;
  clock: RuntimeClock;
  modelsDirectory?: string;
  logger?: PipelineLogger;
  hotkey?: Hotkey;
  helper?: HelperChoice;
  ownerPid?: number;
  windowState?: string;
}

export interface RunningVoicePipeline {
  available: true;
  pipeline: VoicePipelineController;
  helper: AssistantHelper;
  voice: VoiceProcessClient;
  desktop: Desktop;
  stop: () => Promise<void>;
}

export type VoicePipelineStart =
  RunningVoicePipeline | { available: false; reason: PipelineUnavailableReason; detail: string };

export interface PipelinePaths {
  launchScript: string;
  appExecutable: string;
  uvScript: string;
  voiceEnvironment: string;
  modelsDirectory: string;
  modelManifest: string;
  whisperServer: string;
  helperDirectory: string;
  voiceDirectory: string;
}

export const MODELS_VARIABLE = 'ASSISTANT_VOICE_MODELS';

export function pipelinePaths(
  options: Pick<VoicePipelineOptions, 'repository' | 'dataDirectory' | 'modelsDirectory'>,
  environment: NodeJS.ProcessEnv = process.env,
): PipelinePaths {
  const modelsDirectory =
    options.modelsDirectory ??
    environment[MODELS_VARIABLE] ??
    join(options.repository, '.local', 'assistant-models');
  return {
    launchScript: join(options.repository, 'native', 'helper', 'launch.sh'),
    appExecutable: join(
      options.repository,
      'native',
      'helper',
      'build',
      'Crowd Control.app',
      'Contents',
      'MacOS',
      'crowd-control-helper',
    ),
    uvScript: join(options.repository, 'voice', 'scripts', 'uv.sh'),
    voiceEnvironment: join(options.repository, '.local', 'voice-venv', 'bin', 'python'),
    modelsDirectory,
    modelManifest: join(modelsDirectory, 'manifest.json'),
    whisperServer: join(modelsDirectory, 'whisper.cpp', 'build', 'bin', 'whisper-server'),
    helperDirectory: join(options.dataDirectory, 'h'),
    voiceDirectory: join(options.dataDirectory, 'v'),
  };
}

export function missingPrerequisite(
  paths: PipelinePaths,
  helper: HelperChoice,
): { reason: PipelineUnavailableReason; detail: string } | null {
  const helperFile = helper.mode === 'app' ? paths.appExecutable : helper.binary;
  if (!existsSync(helperFile) || (helper.mode === 'app' && !existsSync(paths.launchScript))) {
    return { reason: 'helper_missing', detail: `${helperFile} is missing: run pnpm helper:build` };
  }
  if (!existsSync(paths.uvScript) || !existsSync(paths.voiceEnvironment)) {
    return {
      reason: 'voice_environment_missing',
      detail: `${paths.voiceEnvironment} is missing: run voice/scripts/uv.sh sync`,
    };
  }
  for (const file of [paths.modelManifest, paths.whisperServer]) {
    if (!existsSync(file)) {
      return {
        reason: 'models_missing',
        detail: `${file} is missing: run the voice setup to download the models`,
      };
    }
  }
  return null;
}

export async function startVoicePipeline(
  options: VoicePipelineOptions,
): Promise<VoicePipelineStart> {
  const paths = pipelinePaths(options);
  const helperChoice = options.helper ?? { mode: 'app' };
  const missing = missingPrerequisite(paths, helperChoice);
  if (missing !== null) return { available: false, ...missing };
  const logger = options.logger ?? console;
  const launch: HelperLaunch =
    helperChoice.mode === 'app'
      ? {
          mode: 'app',
          launchScript: paths.launchScript,
          dataDirectory: paths.helperDirectory,
          ownerPid: options.ownerPid,
          windowState: options.windowState,
        }
      : helperChoice.mode === 'child'
        ? {
            mode: 'child',
            binary: helperChoice.binary,
            dataDirectory: paths.helperDirectory,
            ownerPid: options.ownerPid,
            windowState: options.windowState,
          }
        : {
            mode: 'test',
            binary: helperChoice.binary,
            dataDirectory: paths.helperDirectory,
            ownerPid: options.ownerPid,
            windowState: options.windowState,
            captureFile: helperChoice.captureFile,
            playbackSink: helperChoice.playbackSink,
          };
  let helper: AssistantHelper | undefined;
  let voice: VoiceProcessClient | undefined;
  try {
    helper = await AssistantHelper.start(launch, { logger });
    voice = await VoiceProcessClient.start(
      {
        uvScript: paths.uvScript,
        dataDirectory: paths.voiceDirectory,
        helperDirectory: paths.helperDirectory,
        modelsDirectory: paths.modelsDirectory,
        ownerPid: options.ownerPid,
      },
      logger,
    );
    const pipeline = createPipelineCore({
      helper,
      voice,
      settings: options.settings,
      clock: options.clock,
      logger,
      hotkey: options.hotkey,
    });
    await pipeline.start();
    const runningHelper = helper;
    const runningVoice = voice;
    return {
      available: true,
      pipeline,
      helper: runningHelper,
      voice: runningVoice,
      desktop: createDesktop(runningHelper),
      stop: async () => {
        pipeline.dispose();
        await runningVoice.stop();
        await runningHelper.stop();
      },
    };
  } catch (error) {
    await voice?.stop();
    await helper?.stop();
    return { available: false, reason: 'start_failed', detail: (error as Error).message };
  }
}

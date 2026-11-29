import { existsSync, type FSWatcher, watch } from 'node:fs';
import { join } from 'node:path';
import type { Project } from '@crowd-control/protocol';

const LEDGER_SUFFIX = '.md';
export const LOOP_CHANGE_SETTLE_MS = 300;
export const LOOP_FOLDERS_CHECK_MS = 1000 * 60; // 1 min

export type WatchFolder = (
  folder: string,
  onChange: (fileName: string | null) => void,
) => Pick<FSWatcher, 'close'>;

export interface LoopWatchDependencies {
  projects: () => readonly Pick<Project, 'id' | 'path'>[];
  onChange: (projectId: string, scope: string) => void;
  watchFolder?: WatchFolder;
  exists?: (folder: string) => boolean;
  later?: (delayMs: number, task: () => void) => () => void;
}

export interface LoopWatch {
  sync: () => void;
  stop: () => void;
}

export function loopsFolderOf(projectPath: string): string {
  return join(projectPath, '.claude', 'loops');
}

const watchWithNode: WatchFolder = (folder, onChange) => {
  const watcher = watch(folder, (_event, fileName) => {
    onChange(fileName);
  });
  watcher.on('error', () => undefined);
  return watcher;
};

const laterWithTimers = (delayMs: number, task: () => void) => {
  const timer = setTimeout(task, delayMs);
  return () => {
    clearTimeout(timer);
  };
};

export function createLoopWatch(dependencies: LoopWatchDependencies): LoopWatch {
  const watchFolder = dependencies.watchFolder ?? watchWithNode;
  const exists = dependencies.exists ?? existsSync;
  const later = dependencies.later ?? laterWithTimers;
  const watchers = new Map<string, { folder: string; watcher: Pick<FSWatcher, 'close'> }>();
  const settling = new Map<string, () => void>();

  function changed(projectId: string, fileName: string | null): void {
    if (!fileName?.endsWith(LEDGER_SUFFIX)) return;
    const scope = fileName.slice(0, -LEDGER_SUFFIX.length);
    const key = `${projectId}\u0000${scope}`;
    settling.get(key)?.();
    settling.set(
      key,
      later(LOOP_CHANGE_SETTLE_MS, () => {
        settling.delete(key);
        dependencies.onChange(projectId, scope);
      }),
    );
  }

  function unwatch(projectId: string): void {
    watchers.get(projectId)?.watcher.close();
    watchers.delete(projectId);
  }

  return {
    sync: () => {
      const wanted = new Map(
        dependencies.projects().map((project) => [project.id, loopsFolderOf(project.path)]),
      );
      for (const [projectId, { folder }] of watchers) {
        if (wanted.get(projectId) !== folder) unwatch(projectId);
      }
      for (const [projectId, folder] of wanted) {
        if (watchers.has(projectId) || !exists(folder)) continue;
        const watcher = watchFolder(folder, (fileName) => {
          changed(projectId, fileName);
        });
        watchers.set(projectId, { folder, watcher });
      }
    },
    stop: () => {
      for (const projectId of [...watchers.keys()]) unwatch(projectId);
      for (const cancel of settling.values()) cancel();
      settling.clear();
    },
  };
}

export interface KeepWatchingOptions {
  projectsChanged: (listener: () => void) => () => void;
  every: (delayMs: number, task: () => void) => () => void;
}

export function keepLoopsWatched(loopWatch: LoopWatch, options: KeepWatchingOptions): () => void {
  let watching = true;
  const syncWhileWatching = () => {
    if (watching) loopWatch.sync();
  };
  loopWatch.sync();
  const stopChecking = options.every(LOOP_FOLDERS_CHECK_MS, syncWhileWatching);
  const stopListening = options.projectsChanged(syncWhileWatching);
  return () => {
    watching = false;
    stopListening();
    stopChecking();
    loopWatch.stop();
  };
}

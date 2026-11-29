const OWNER_CHECK_MS = 1000;

export function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export interface OwnerWatch {
  ownerGone: () => void;
  isAlive?: (pid: number) => boolean;
  intervalMs?: number;
}

export function watchOwner(
  pid: number,
  { ownerGone, isAlive = processIsAlive, intervalMs = OWNER_CHECK_MS }: OwnerWatch,
): () => void {
  const timer = setInterval(() => {
    if (isAlive(pid)) return;
    clearInterval(timer);
    ownerGone();
  }, intervalMs);
  timer.unref();
  return () => {
    clearInterval(timer);
  };
}

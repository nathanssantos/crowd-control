import { useSyncExternalStore } from 'react';

export interface LazyValue<Value> {
  load: () => Promise<void>;
  useValue: () => Value | null;
}

export function lazyValue<Value>(importer: () => Promise<Value>): LazyValue<Value> {
  let value: Value | null = null;
  let loading: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  const load = () => {
    loading ??= importer().then((loaded) => {
      value = loaded;
      for (const listener of listeners) listener();
    });
    return loading;
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    void load();
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    load,
    useValue: () => useSyncExternalStore(subscribe, () => value),
  };
}

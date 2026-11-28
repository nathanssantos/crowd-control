export interface DesktopWindow {
  id: string;
  app: string;
  title: string;
}

export interface AssistantDesktop {
  openAddress: (url: string) => Promise<void>;
  openApp: (name: string) => Promise<void>;
  focus: (target: { windowId: string } | { app: string }) => Promise<void>;
  listWindows: () => Promise<DesktopWindow[]>;
  notify: (title: string, body: string) => Promise<void>;
}

const CLASSES_OF_SIZE = { sm: ['min-h-8', 'size-8'], md: ['min-h-9', 'size-9'] };

function sizeOf(control: Element): string {
  const [size] = Object.entries(CLASSES_OF_SIZE)
    .filter(([, names]) => names.some((name) => control.classList.contains(name)))
    .map(([name]) => name);
  return size ?? 'neither';
}

export function sizesOfControls(controls: Element[]): string[] {
  return [...new Set(controls.map(sizeOf))];
}

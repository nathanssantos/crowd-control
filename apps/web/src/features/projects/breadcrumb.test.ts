import { describe, expect, it } from 'vitest';
import { breadcrumbOf, folderNameOf } from './breadcrumb.ts';

describe('breadcrumb of a folder', () => {
  it('each folder of the path leads to its own path', () => {
    expect(breadcrumbOf('/home/dev/shop')).toEqual([
      { label: 'home', path: '/home' },
      { label: 'dev', path: '/home/dev' },
      { label: 'shop', path: '/home/dev/shop' },
    ]);
  });

  it('the root has no folder to show', () => {
    expect(breadcrumbOf('/')).toEqual([]);
  });

  it('a trailing separator adds no folder', () => {
    expect(breadcrumbOf('/home/dev/').map((crumb) => crumb.label)).toEqual(['home', 'dev']);
  });

  it('the name of a folder is the last part of its path', () => {
    expect(folderNameOf('/home/dev/shop')).toBe('shop');
  });

  it('the root has no name', () => {
    expect(folderNameOf('/')).toBe('');
  });
});

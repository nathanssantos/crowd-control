import { describe, expect, it } from 'vitest';
import { faceColumnShaderOf, faceShaderOf } from './faceShader.ts';

describe('the face shaders', () => {
  it('a drawing with no loop compiles the shaders that know nothing of seams', () => {
    expect(faceColumnShaderOf({ seamed: false })).not.toContain('seam');
    expect(faceShaderOf({ seamed: false })).not.toContain('seam');
    expect(faceShaderOf({ seamed: false })).not.toContain('columnsAlongStroke');
  });

  it('a drawing with a loop blends the waves, the scan light and the glow lookups', () => {
    expect(faceColumnShaderOf({ seamed: true })).toContain('columnSeamWeight(u_seams[k], x)');
    expect(faceShaderOf({ seamed: true })).toContain('seamedScanLight(x, t)');
    expect(faceShaderOf({ seamed: true })).toContain('columnsAlongStroke(along + DENSITY, x)');
  });
});

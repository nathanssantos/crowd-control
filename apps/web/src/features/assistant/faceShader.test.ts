import { describe, expect, it } from 'vitest';
import { faceColumnShaderOf, faceShaderOf } from './faceShader.ts';

describe('the face shaders', () => {
  it('the plain line compiles the shaders that know nothing of drawings', () => {
    expect(faceColumnShaderOf({ drawing: false })).not.toContain('seam');
    expect(faceShaderOf({ drawing: false })).not.toContain('seam');
    expect(faceShaderOf({ drawing: false })).not.toContain('columnsAlongStroke');
  });

  it('a drawing blends its loops, wraps its glow lookups and lights every part it is near', () => {
    expect(faceColumnShaderOf({ drawing: true })).toContain('columnSeamWeight(u_seams[k], x)');
    expect(faceShaderOf({ drawing: true })).toContain('seamedScanLight(x, t)');
    expect(faceShaderOf({ drawing: true })).toContain(
      'columnsAlongStroke(alongPath + DENSITY * pixelStretch, x)',
    );
    expect(faceShaderOf({ drawing: true })).toContain(
      'lit = max(lit, litAt(part, extra.x, extra.y, extra.w))',
    );
  });

  it('only a drawing mirrors the glow past an open stroke end, so the plain line keeps its shader', () => {
    expect(faceShaderOf({ drawing: true })).toContain('mirroredGlowShare(a, b, part, openEnd, p)');
    expect(faceShaderOf({ drawing: false })).not.toContain('mirrored');
  });
});

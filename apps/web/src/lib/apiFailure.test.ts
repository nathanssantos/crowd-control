import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/errors.ts';
import { isNotFound, retryOnlyWhenTheServiceDidNotAnswer } from './apiFailure.ts';

describe('failures of the service', () => {
  it('only a 404 from the service counts as not found', () => {
    expect(isNotFound(new ApiError({ status: 404, code: 'not_found', message: 'Gone.' }))).toBe(
      true,
    );
    expect(isNotFound(new ApiError({ status: 502, code: 'skill_failed', message: 'Broke.' }))).toBe(
      false,
    );
    expect(isNotFound(new TypeError('Failed to fetch'))).toBe(false);
  });

  it('an answer of the service is never asked again by itself', () => {
    expect(
      retryOnlyWhenTheServiceDidNotAnswer(
        0,
        new ApiError({ status: 502, code: 'skill_failed', message: 'Broke.' }),
      ),
    ).toBe(false);
  });

  it('a request that never got an answer is tried once more, and no more', () => {
    const noAnswer = new TypeError('Failed to fetch');
    expect(retryOnlyWhenTheServiceDidNotAnswer(0, noAnswer)).toBe(true);
    expect(retryOnlyWhenTheServiceDidNotAnswer(1, noAnswer)).toBe(false);
  });
});

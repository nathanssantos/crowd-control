import { describe, expect, it } from 'vitest';
import { type LicencePolicy, licenceViolations } from './licences.ts';

const POLICY: LicencePolicy = {
  allowed: ['MIT', 'ISC'],
  exceptions: [{ package: 'vendor-sdk', licence: 'Unknown', reason: 'commercial terms' }],
};

describe('licence policy', () => {
  it('passes when every package uses an allowed licence or has its exception', () => {
    expect(
      licenceViolations(
        {
          MIT: [{ name: 'left-pad', versions: ['1.0.0'] }],
          ISC: [{ name: 'glob', versions: ['10.0.0'] }],
          Unknown: [{ name: 'vendor-sdk', versions: ['0.3.0'] }],
        },
        POLICY,
      ),
    ).toEqual([]);
  });

  it('names the package, its versions and the licence that is not allowed', () => {
    expect(
      licenceViolations(
        {
          'GPL-3.0': [{ name: 'copyleft', versions: ['2.0.0', '2.1.0'] }],
          Unknown: [{ name: 'vendor-sdk', versions: ['0.3.0'] }],
        },
        POLICY,
      ),
    ).toEqual(['copyleft@2.0.0, 2.1.0 uses GPL-3.0, which is not allowed.']);
  });

  it('an exception covers only its own licence, not another one of the same package', () => {
    expect(
      licenceViolations({ 'AGPL-3.0': [{ name: 'vendor-sdk', versions: ['0.4.0'] }] }, POLICY),
    ).toEqual([
      'vendor-sdk@0.4.0 uses AGPL-3.0, which is not allowed.',
      'The exception for vendor-sdk (Unknown) matches no installed package: remove it.',
    ]);
  });

  it('an exception that matches nothing fails, so the list never outlives the dependency', () => {
    expect(licenceViolations({ MIT: [{ name: 'left-pad', versions: ['1.0.0'] }] }, POLICY)).toEqual(
      ['The exception for vendor-sdk (Unknown) matches no installed package: remove it.'],
    );
  });
});

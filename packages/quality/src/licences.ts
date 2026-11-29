import { z } from 'zod';

export const licenceListingSchema = z.record(
  z.string(),
  z.array(z.object({ name: z.string(), versions: z.array(z.string()) })),
);

export const licencePolicySchema = z.strictObject({
  allowed: z.array(z.string().min(1)),
  exceptions: z.array(
    z.strictObject({
      package: z.string().min(1),
      licence: z.string().min(1),
      reason: z.string().min(1),
    }),
  ),
});

export type LicenceListing = z.infer<typeof licenceListingSchema>;
export type LicencePolicy = z.infer<typeof licencePolicySchema>;

export function licenceViolations(listing: LicenceListing, policy: LicencePolicy): string[] {
  const allowed = new Set(policy.allowed);
  const excused = new Set(policy.exceptions.map((each) => `${each.package}\u0000${each.licence}`));
  const used = new Set<string>();
  const violations: string[] = [];
  for (const [licence, packages] of Object.entries(listing)) {
    for (const installed of packages) {
      const key = `${installed.name}\u0000${licence}`;
      if (excused.has(key)) {
        used.add(key);
        continue;
      }
      if (allowed.has(licence)) continue;
      violations.push(
        `${installed.name}@${installed.versions.join(', ')} uses ${licence}, which is not allowed.`,
      );
    }
  }
  for (const exception of policy.exceptions) {
    if (!used.has(`${exception.package}\u0000${exception.licence}`)) {
      violations.push(
        `The exception for ${exception.package} (${exception.licence}) matches no installed package: remove it.`,
      );
    }
  }
  return violations;
}

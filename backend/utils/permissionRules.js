/**
 * Map a shortfall to the supported permission allowance tiers.
 * Shortfalls above two hours are handled by the normal attendance rules.
 */
export const getPermissionTierForShortfall = (shortfallHours) => {
  const shortfall = Number(shortfallHours || 0);

  if (!Number.isFinite(shortfall) || shortfall <= 0 || shortfall > 2) return 0;
  if (shortfall <= 1) return 1;
  if (shortfall <= 1.5) return 1.5;
  return 2;
};

export const getPermissionHoursForShortfall = (workingHours, minimumHours) => {
  const worked = Number(workingHours || 0);
  const required = Number(minimumHours || 0);
  return getPermissionTierForShortfall(Math.max(0, required - worked));
};

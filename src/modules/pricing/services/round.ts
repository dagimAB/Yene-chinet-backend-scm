export const round2 = (value: number): number => {
  if (!Number.isFinite(value)) return 0;
  const sign = value < 0 ? -1 : 1;
  const absolute = Math.abs(value);
  return sign * (Math.round((absolute + Number.EPSILON) * 100) / 100);
};

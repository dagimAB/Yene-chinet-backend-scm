export function calculateDriverPenalty(estimatedPrice: number): number {
  return Math.max(50, Math.min(500, Math.round(estimatedPrice * 0.1)));
}

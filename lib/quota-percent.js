// Callers resolve units and direction first. Keep the same six decimal places
// as the Qwen adapter so formatting and warning thresholds use the reading,
// without passing binary subtraction noise into snapshots.
export function quotaPercent(points) {
  return Math.round(Math.max(0, Math.min(100, points)) * 1e6) / 1e6
}

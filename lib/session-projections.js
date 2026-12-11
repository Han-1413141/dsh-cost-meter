/** DSH 0.3 reads registered views through getProjections. Older hosts expose snapshot. */
export function sessionProjectionValues(ctx, session, keys) {
  const registry = ctx?.get?.('sessionProjections')
  const snapshot = typeof registry?.getProjections === 'function'
    ? registry.getProjections(session, keys)
    : registry?.snapshot?.(session, keys)
  const values = snapshot?.values ?? {}
  // A stopped projection still returns its last successful value. Keep the
  // other views from the same snapshot, including those from pre-meta hosts.
  if (!snapshot?.meta) return values
  return Object.fromEntries(Object.entries(values).filter(([key]) => snapshot.meta[key]?.error !== true))
}

/** DSH 0.3 reads registered views through getProjections. Older hosts expose snapshot. */
export function sessionProjectionValues(ctx, session, keys) {
  const registry = ctx?.get?.('sessionProjections')
  const snapshot = typeof registry?.getProjections === 'function'
    ? registry.getProjections(session, keys)
    : registry?.snapshot?.(session, keys)
  return snapshot?.values ?? {}
}

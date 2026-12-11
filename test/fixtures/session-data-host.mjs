// DSH 0.3 separates the Session class, event data and view registry. These
// detached sessions use the host's own data service without opening a profile.
export async function sessionDataHost(load) {
  const [{ Context }, { Session }, { default: PersistedSessionData }] = await Promise.all([
    load('cordis'), load('dsh-session-store'), load('dsh-session-data-persisted'),
  ])
  const ctx = new Context()
  await ctx.plugin(PersistedSessionData)
  function fromData(data, mode) {
    ctx.effect(() => () => data.close(), 'test session data')
    return Session.fromData(data, { mode })
  }
  return {
    ctx,
    async create(id, meta) {
      return fromData(await ctx.sessionData.create(id, meta, { seed: [] }), 'create')
    },
    async restore(header, seed, inheritedEventCount) {
      return fromData(await ctx.sessionData.create(header, { seed, inheritedEventCount }), 'restore')
    },
    async fork(session, id, meta) {
      const data = await session.readonlyView().fork(id, { at: session.seq - 1, meta })
      return fromData(data, 'create')
    },
  }
}

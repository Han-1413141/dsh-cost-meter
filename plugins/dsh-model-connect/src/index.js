import { createQuotaModelAccess } from '../../../lib/quota-model-access.js'

export const name = 'model-connect'

export function apply(ctx) {
  let active = true
  const access = createQuotaModelAccess({
    ctx, config: () => ({}), active: () => active,
  })
  const service = { quotaModelAccess: access }
  Object.defineProperty(service, 'typertRemote', {
    value: { service, serviceKey: 'modelConnect', namespace: 'modelConnect' },
  })
  ctx.effect(() => () => { active = false }, 'model-connect: stop pending changes')
  ctx.provide('modelConnect', service)
}

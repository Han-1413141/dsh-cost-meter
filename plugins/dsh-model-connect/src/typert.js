import { modelDescriptor } from '../../../lib/quota-model-wire.js'

const pkg = 'dsh-model-connect'
export const TYPERT = {
  package: pkg, face: 'host', schemas: [],
  invocations: [modelDescriptor(pkg, 'modelConnect')],
  model: {
    services: [{
      key: 'modelConnect', exportName: 'ModelConnectService', tags: [], types: [],
      summary: '快捷接入模型。Add model providers to DSH.',
      description: 'Configure credentials and models through the active DSH host.',
      members: [{
        kind: 'method', name: 'quotaModelAccess',
        signature: 'quotaModelAccess(request: QuotaModelQuery): Promise<QuotaModelResult>',
        summary: 'Manage a supported model provider and its credential.',
      }],
    }],
    events: [], objects: [],
  },
}
export default TYPERT

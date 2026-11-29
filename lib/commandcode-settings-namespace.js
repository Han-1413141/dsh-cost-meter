import { loadCommandCodeHostModule, requireCommandCodeHostModule } from './commandcode-host-module.js'

// Use the running engine's schema and volatile wrapper. Standalone ledger tools
// and older hosts can load the plugin without the Models settings service.
function modelsConfig(schema) {
  const z = schema?.default
  const field = z?.object?.({}).default({})
  return field?.volatile ? z.object({ commandcode: field.volatile() }) : undefined
}

export let Config
try { Config = modelsConfig(requireCommandCodeHostModule('schemastery')) } catch {}

export async function prepareCommandCodeConfig() {
  if (!Config) Config = modelsConfig(await loadCommandCodeHostModule('schemastery').catch(() => null))
  return Config
}

export function commandCodeSettingsNamespace(ctx) {
  return ctx?.fiber?.entry?.options?.id || 'cost-meter'
}

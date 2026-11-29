/** Observe a matching proxy launch while Cordis discovers the package. */
import { createRequire } from 'node:module'
import { installBillionAuto } from '../lib/billion-context-auto.js'

const releaseLoading = installBillionAuto()
const require = createRequire(import.meta.url)
export const name = 'cost-meter'
const settings = await import(new URL('./commandcode-settings-namespace.js', import.meta.url).href)
export const Config = await settings.prepareCommandCodeConfig()
const loadingTimer = setTimeout(releaseLoading, 0)
loadingTimer.unref?.()

export async function apply(ctx) {
  clearTimeout(loadingTimer)
  try {
    const profile = ctx.get?.('profileContext')?.name
    const core = new URL('./index.js', import.meta.url)
    core.search = new URL(import.meta.url).search
    if (profile === 'web' || profile === 'desktop') {
      const { applyGui } = await import(new URL('./gui-startup.js', import.meta.url).href)
      const entry = require.resolve('./index.js')
      if (process.features.require_module && !require.cache[entry]) return applyGui(ctx, () => require(entry))
      // Older Node versions and hot reloads use an ESM import. Accounting and
      // history recovery still wait for a live request or an opened conversation.
      const loaded = await import(core.href)
      return applyGui(ctx, () => loaded)
    }
    const plugin = await import(core.href)
    return plugin.apply(ctx)
  } finally { releaseLoading() }
}

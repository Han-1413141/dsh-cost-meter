/** Runs only in the original billion-context proxy's loader worker. */
import { readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readBillionInstallation } from './billion-context-layout.js'
import { patchBillionRuntime } from './billion-context-patch.js'

const modules = new Map()
export function initialize({ target, fingerprint }) {
  try {
    const entry = fileURLToPath(target)
    const pkg = JSON.parse(readFileSync(new URL('../package.json', target), 'utf8'))
    if (pkg.name !== 'billion-context' || pkg.dshCostMeterCompatibility) return
    const runtime = readBillionInstallation(entry)
    if (runtime.fingerprint !== fingerprint) return
    const helpers = { proxy: new URL('./billion-context-proxy.js', import.meta.url).href }
    for (const { path, kind, source } of runtime.modules) {
      if (kind !== 'native') modules.set(pathToFileURL(path).href, { source, patched: patchBillionRuntime(source, kind, helpers).source })
    }
  } catch { modules.clear() }
}
export async function load(url, context, nextLoad) {
  const result = await nextLoad(url, context), module = modules.get(url)
  if (!module || result.format !== 'module') return result
  try {
    const source = result.source == null ? readFileSync(new URL(url), 'utf8') : Buffer.from(result.source).toString('utf8')
    return source === module.source ? { ...result, source: module.patched } : result
  } catch { return result }
}

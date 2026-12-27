import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

// Keep the HTTP check and concurrent context lookups on the same host set.
export const checkWebStartup = version => version.startsWith('0.4.') ||
  ['0.3.0-rc.2', '0.3.0-rc.3', '0.3.0-rc.4', '0.3.0-rc.5'].includes(version)

// A listening TCP port alone does not imply the DSH event loop is responsive.
export async function assertHostHttp(port, profile) {
  const signal = AbortSignal.timeout(15000)
  for (;;) {
    try {
      const response = await fetch('http://127.0.0.1:' + port + '/', { signal, redirect: 'manual' })
      const bytes = (await response.arrayBuffer()).byteLength
      assert.ok([200, 401, 403].includes(response.status), 'unexpected status ' + response.status)
      assert.ok(bytes > 0, 'host returned no data')
      console.log('[ok] #691 HTTP', process.platform, process.arch, profile, response.status, bytes, 'bytes')
      return
    } catch (error) {
      if (signal.aborted || error.cause?.code !== 'ECONNREFUSED') throw error
      await delay(100)
    }
  }
}

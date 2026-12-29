import { fileURLToPath } from 'node:url'

// Keep the real trajectory calculation and query semantics in the preview.
// Redirect every host import made by this module, including Node builtins.
const trajectory = fileURLToPath(new URL('../../lib/trajectory.js', import.meta.url))
const adapter = fileURLToPath(new URL('./billing-trajectory-host.js', import.meta.url))
export const billingTrajectoryPlugin = {
  name: 'offline-billing-trajectory',
  setup(build) {
    build.onResolve({ filter: /.*/ }, args => args.importer === trajectory ? { path: adapter } : undefined)
  },
}

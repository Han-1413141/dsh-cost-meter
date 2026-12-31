import vm from 'node:vm'
import { readFileSync } from 'node:fs'

// Exercise the same component and helpers as the Usage tab without a DOM.
export function usageModelPanel(react, helpers) {
  let Panel
  const load = module => {
    const overview = module.factory(() => react).mount()
    overview({ view: 'panels', children: (_, __, component) => { Panel = component } })
  }
  vm.runInNewContext(readFileSync(new URL('../../src/settings-overview/index.js', import.meta.url), 'utf8'),
    { window: { __ModuleLoader__: { load } } })
  return props => Panel({ ...props, helpers })
}

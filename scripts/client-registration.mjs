/** Preserve the native chunk/require.async contract when dsh-loader wraps load.
 * dsh-loader 1.3.5 forwards only {id, factory}, discarding chunk and require.async.
 * Use its saved registration function for our own modules; leave the shared
 * facade, other plugins, duplicate-registration errors and HMR unchanged.
 */
export function registerCostMeterClient(registration) {
  const loader = window.__ModuleLoader__
  const wrapper = loader[Symbol.for('@dsh-plugin/dsh-loader:load-wrap')]
  const load = registration.id === 'dsh-cost-meter' && loader.load === wrapper?.ours && typeof wrapper.original === 'function'
    ? wrapper.original : loader.load
  return load.call(loader, registration)
}

function withStylesheets(registration) {
  // The renderer asks for metadata after the factory has materialized. Older
  // renderers use the legacy node. Retire it as soon as a renderer owns the CSS.
  const stylesheets = {}
  const defineStyles = read => {
    const nodes = new Set()
    const sheet = {
      managed: false,
      track(node) { if (node) nodes.add(node) },
    }
    const path = (registration.chunk ?? 'client.js').replace(/\.js$/, '.css')
    stylesheets[path] = { text() {
      sheet.managed = true
      for (const node of nodes) node.remove()
      nodes.clear()
      return read()
    } }
    return sheet
  }
  return {
    ...registration,
    meta: () => ({ stylesheets }),
    factory: require => registration.factory(require, defineStyles),
  }
}

export function withClientRegistration(source) {
  const marker = 'window.__ModuleLoader__.load('
  if (source.split(marker).length !== 2) throw Error('Expected one cost-meter client registration')
  const register = '(' + registerCostMeterClient.toString() + ')'
  const wrapper = source.includes('defineStyles') ? '(value => ' + register + '((' + withStylesheets.toString() + ')(value)))' : register
  return source.replace(marker, () => wrapper + '(')
}

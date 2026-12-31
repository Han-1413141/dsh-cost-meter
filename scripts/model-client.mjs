import { readFileSync } from 'node:fs'
import { javascriptLiteral } from './javascript-literal.mjs'
import { sidebarLogoGeometry } from './sidebar-logo-geometry.mjs'
import { QUOTA_MODEL_CATALOG } from '../lib/quota-model-catalog.js'

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const part = name => read('src/quota-models/' + name + '.js')

// Both packages ship the same picker and validation logic. Keep the plugin
// namespaces distinct so either package can be loaded or removed independently.
export function modelClientSource(standalone = false) {
  const logos = sidebarLogoGeometry(JSON.parse(read('src/sidebar-icons/logos.json')))
  const names = ['deepseek', 'claude', 'openai', 'opencode', 'qwen', 'zai', 'minimax', 'kimi', 'openrouter',
    'siliconcloud', 'cline', 'volcengine', 'xiaomimimo', 'baiducloud', 'tokenrhythm']
  const marks = Object.fromEntries(names.map(name => [name, logos[name]]))
  marks.modelgo = 'data:image/svg+xml;base64,' + Buffer.from(read('src/plan-settings/modelgo.svg')).toString('base64')
  let source = part('index')
  if (standalone) {
    source = source.replace("id: 'dsh-cost-meter', chunk: 'client.quota-models.js'", "id: 'dsh-model-connect'")
      .replace("pkg = 'dsh-cost-meter', service = 'costMeter'", "pkg = 'dsh-model-connect', service = 'modelConnect'")
      .replace("pkg + '-quota-models'", 'pkg')
      .replace('/* QUOTA_MODEL_CLIENT */', () => read('plugins/dsh-model-connect/src/client.js'))
      .replace('return { mount, CONTRIBUTION }', 'return { inject, apply }')
      .replace("/* QUOTA_MODEL_EXTRA_CSS */ ''", () => javascriptLiteral(read('plugins/dsh-model-connect/src/style.css')))
  }
  return source.replace('/* QUOTA_MODEL_CATALOG */ []', () => javascriptLiteral(QUOTA_MODEL_CATALOG))
    .replace('/* QUOTA_MODEL_WIRE */', () => read('lib/quota-model-wire.js').replace(/^export /gm, ''))
    .replace('/* QUOTA_MODEL_LOGOS */ {}', () => javascriptLiteral(marks))
    .replace('/* QUOTA_MODEL_PICKER */', () => part('picker'))
    .replace('/* QUOTA_MODEL_PANEL */', () => part('panel'))
}

export function quotaSectionSource() {
  const entries = {}
  for (const { source, id } of QUOTA_MODEL_CATALOG) {
    if (!source.startsWith('api:')) entries[source] ??= id
  }
  const shared = QUOTA_MODEL_CATALOG.filter(item => item.shared).map(item => item.id)
  return read('src/plan-settings/quota-section.js')
    .replace('/* QUOTA_FINDER */', () => read('src/plan-settings/quota-finder.js'))
    .replace('/* QUOTA_SETUP */', () => read('src/plan-settings/quota-setup.js'))
    .replace('/* FINDER_LOGOS */ {}', () => javascriptLiteral(sidebarLogoGeometry(JSON.parse(read('src/sidebar-icons/logos.json')))))
    .replace('/* MODEL_BY_SOURCE */ {}', () => javascriptLiteral(entries))
    .replace('/* MODEL_SHARED */ []', () => javascriptLiteral(shared))
}

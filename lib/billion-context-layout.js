import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { billionCompatibilityError } from './billion-context-compatibility.js'

const requireParser = createRequire(import.meta.url)
const proxyEntry = 'dist/index.js', nativeEntry = 'dist/agent/dsh-native.js'

// Published split bundles import these bindings directly. Only accept the package's
// own content-named chunks. An unknown layout keeps the original runtime untouched.
function importsOf(source) {
  const { parse } = requireParser('acorn')
  const program = parse(source, { sourceType: 'module', ecmaVersion: 'latest' })
  return program.body.filter(node => node.type === 'ImportDeclaration')
}
function importedChunk(declarations, binding, prefix) {
  const imports = declarations.filter(node => node.specifiers.some(
    item => item.type === 'ImportSpecifier' && item.imported.name === binding))
  const path = imports.length === 1 ? imports[0].source.value : ''
  const name = path.startsWith(prefix) ? path.slice(prefix.length) : ''
  if (!/^bili-[A-Z0-9]{8}\.js$/.test(name)) throw billionCompatibilityError('chunk_import_changed:' + binding)
  return 'dist/chunks/' + name
}

export function billionRuntimeLayout(read) {
  const proxy = read(proxyEntry), native = read(nativeEntry)
  const files = []
  if (proxy.includes('./chunks/bili-') && !/\bfunction\s+handle\s*\(/.test(proxy)) {
    const request = importedChunk(importsOf(proxy), 'startServer', './chunks/')
    const server = importsOf(read(request))
    files.push([request, 'request'], [importedChunk(server, 'fetchWithTimeout', './'), 'transport'],
      [importedChunk(server, 'withExternalSummaryTools', './'), 'summary'])
  } else files.push([proxyEntry, 'proxy'])
  const nativeFile = native.includes('../chunks/bili-') && !/\bfunction\s+installNativeFetchIntercept\s*\(/.test(native)
    ? importedChunk(importsOf(native), 'installNativeFetchIntercept', '../chunks/') : nativeEntry
  files.push([nativeFile, 'native'])
  if (new Set(files.map(([file]) => file)).size !== files.length) throw billionCompatibilityError('ambiguous_runtime_chunks')
  return files
}

export function readBillionInstallation(script) {
  const root = dirname(dirname(script)), sources = new Map()
  const read = file => {
    if (!sources.has(file)) {
      const path = join(root, file)
      if (relative(root, realpathSync(path)) !== relative(root, path) || statSync(path).size > 32 * 1024 * 1024) {
        throw billionCompatibilityError('runtime_path_changed')
      }
      sources.set(file, readFileSync(path, 'utf8'))
    }
    return sources.get(file)
  }
  const modules = billionRuntimeLayout(read).map(([file, kind]) => ({ path: join(root, file), kind, source: read(file) }))
  const hash = createHash('sha256')
  for (const [file, source] of sources) hash.update(file).update('\0').update(source).update('\0')
  return { modules, paths: [...sources.keys()].map(file => join(root, file)), fingerprint: hash.digest('hex') }
}

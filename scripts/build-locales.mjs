import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { javascriptLiteral } from './javascript-literal.mjs'
import { withClientRegistration } from './client-registration.mjs'
import { UI_LOCALES, normalizeUiLocale } from '../lib/ui-locales.js'

export function includeLocales(source) {
  // The main UI only needs the codes. Native names live in the display page.
  const codes = Object.fromEntries(Object.keys(UI_LOCALES).map(code => [code, 1]))
  return source.replace(/\/\* UI_LOCALES_BEGIN \*\/[\s\S]*?\/\* UI_LOCALES_END \*\//,
    () => 'const UI_LOCALES=' + javascriptLiteral(codes) + ';\n' + normalizeUiLocale.toString().replace('normalizeUiLocale', 'supportedLocale'))
}

export function includeLanguageChoices(source) {
  const marker = "/* UI_LANGUAGE_CHOICES */ [['zh', '简体中文'], ['en', 'English']]"
  assert(source.includes(marker), 'missing language selector')
  return source.replace(marker, () => javascriptLiteral(Object.entries(UI_LOCALES)))
}

// This function runs in the browser. A stale cached index must never pair a
// translated amount, warning or confirmation with the wrong source string.
function createLanguage(code, pack, keys, revision) {
  if (code !== pack.id || pack.revision !== revision || keys.length !== pack.values.length) {
    throw Error('Incompatible cost meter translation data')
  }
  const inline = new Map(keys.map((key, i) => [key, pack.values[i]]))
  return Object.freeze({
    id: code,
    dir: ['ar', 'fa', 'he', 'ur'].includes(code) ? 'rtl' : 'ltr',
    messages: pack.messages,
    text: (zh, en) => inline.get(zh) ?? en,
  })
}

const placeholders = text => (text.match(/\{[a-zA-Z]\w*\}/g) || []).sort()
export function buildLanguagePacks(root, messages) {
  const read = file => JSON.parse(readFileSync(resolve(root, file + '.json'), 'utf8'))
  const emit = (name, body) => {
    const chunk = 'client.lang-' + name + '.js'
    const registration = "window.__ModuleLoader__.load({id:'dsh-cost-meter',chunk:'" + chunk + "',factory:()=>{" + body + "}})"
    const code = '// Generated from src/i18n by scripts/build.mjs.\n;' + withClientRegistration(registration) + '\n'
    assert(Buffer.byteLength(code) <= 262144, chunk + ' exceeds DSH STORE bound')
    writeFileSync(resolve(root, 'lib', chunk), code)
  }
  const ids = Object.keys(UI_LOCALES).filter(id => id !== 'zh' && id !== 'en')
  const keys = Object.keys(read('src/i18n/ru/inline')).sort()
  const revision = createHash('sha256').update(JSON.stringify(keys)).digest('hex').slice(0, 16)
  emit('keys', 'const keys=' + javascriptLiteral(keys) + ';return {create:(code,pack)=>(' + createLanguage.toString().replaceAll('\r\n', '\n')
    + ')(code,pack,keys,"' + revision + '")}')
  const names = [...new Set([...Object.keys(messages.zh), ...Object.keys(messages.en)])].sort()
  for (const id of ids) {
    const dict = read('src/i18n/' + id + '/messages')
    const inline = read('src/i18n/' + id + '/inline')
    const meta = read('locale/' + id).meta
    assert(meta.title?.trim() && meta.description?.trim(), id + ': plugin metadata')
    assert.deepEqual(Object.keys(dict).sort(), names, id + ': main dictionary keys')
    assert.deepEqual(Object.keys(inline).sort(), keys, id + ': inline dictionary keys')
    for (const key of names) {
      assert(dict[key]?.trim(), id + ': empty ' + key)
      assert.deepEqual(placeholders(dict[key]), placeholders(messages.en[key] ?? messages.zh[key]), id + ': ' + key)
    }
    for (const key of keys) {
      assert(inline[key]?.trim(), id + ': empty ' + key)
      if (key.includes('{{NAME}}')) assert(inline[key].includes('{{NAME}}'), id + ': invalid example credential variable')
    }
    const data = { id, revision, messages: dict, values: keys.map(key => inline[key]) }
    emit(id.toLowerCase(), 'return ' + javascriptLiteral(data))
  }
  console.log('✓ ' + ids.length + ' on-demand locales, ' + names.length + ' messages and ' + keys.length + ' inline translations each')
}

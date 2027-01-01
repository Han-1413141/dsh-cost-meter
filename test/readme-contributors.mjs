// Offline checks. The maintainer command additionally compares the live GitHub list.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { commitAuthors, profiles, updateReadme } from '../scripts/update-contributors.mjs'

const person = { id: 1, type: 'User', login: 'dev', html_url: 'https://github.com/dev', avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4' }
const bot = { id: 2, type: 'Bot', login: 'build[bot]', html_url: 'https://github.com/apps/build', avatar_url: 'https://avatars.githubusercontent.com/in/3?v=4' }
const warnings = []
const authors = commitAuthors('42', [{ author: person }, { author: null, sha: 'abcdef1234567890' }], msg => warnings.push(msg))
assert.deepEqual(authors, [person])
assert.equal(warnings.length, 1)
assert.match(warnings[0], /#42.*abcdef123456.*未关联/)
const list = profiles([person, bot, ...authors])
assert.equal(list.people.length, 1)
assert.equal(list.bots.length, 1)
const template = 'before\n<!-- contributors:start -->\n<!-- contributors:end -->\nafter'
const next = updateReadme(template, list, true)
assert.match(next, /^before\n[\s\S]*github.com\/dev[\s\S]*Automation bots[\s\S]*github.com\/apps\/build[\s\S]*\nafter$/)
assert.equal(updateReadme(next, list, true), next)
assert.throws(() => updateReadme(next, profiles([person]), true), /名单减少/)
assert.throws(() => updateReadme(template + template, list, true), /标记/)
assert.throws(() => profiles([]), /贡献者/)
assert.throws(() => profiles([{ ...person, html_url: 'https://example.invalid' }]), /地址异常/)

let expected
for (const name of ['README.md', 'README.zh-CN.md', 'README.en.md']) {
  const text = readFileSync(new URL('../' + name, import.meta.url), 'utf8')
  assert.match(text, /href="#contributors"/)
  const block = text.match(/<!-- contributors:start -->([\s\S]+?)<!-- contributors:end -->/)?.[1]
  assert.ok(block)
  const links = [...block.matchAll(/<a href="([^"]+)" title="@([^"]+)"><img src="([^"]+)"/g)]
  assert.ok(links.some(([, url]) => url.startsWith('https://github.com/apps/')))
  assert.ok(links.some(([, url]) => !url.startsWith('https://github.com/apps/')))
  assert.equal(new Set(links.map(row => row[2])).size, links.length)
  expected ??= links.map(row => row[0])
  assert.deepEqual(links.map(row => row[0]), expected)
}
console.log(`[ok] README contributor lists agree on ${expected.length} unique accounts including bots`)

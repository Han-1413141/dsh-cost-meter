#!/usr/bin/env node
// Keep individual profile links on the README instead of caching one avatar grid.
// Optional --pr numbers cover commit authors before GitHub refreshes its statistics.
import { execFileSync } from 'node:child_process'
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const repo = 'Han-1413141/dsh-cost-meter'
const start = '<!-- contributors:start -->'
const end = '<!-- contributors:end -->'
const readmes = ['README.md', 'README.zh-CN.md', 'README.en.md']

function github(path) {
  const text = execFileSync('gh', ['api', '--hostname', 'github.com', '--paginate', '--slurp',
    `repos/${repo}/${path}?per_page=100`], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
  return JSON.parse(text).flat()
}

export function commitAuthors(number, commits, warn = console.warn) {
  const authors = []
  for (const { author, sha } of commits) {
    if (author) authors.push(author)
    else warn(`请人工核对 PR #${number} 的提交 ${sha.slice(0, 12)}，GitHub 未关联作者账号。`)
  }
  return authors
}

export function profiles(accounts) {
  const people = []
  const bots = []
  const seen = new Set()
  for (const { id, type, login, html_url, avatar_url } of accounts) {
    if (seen.has(id)) continue
    const bot = type === 'Bot'
    const slug = bot ? login.replace(/\[bot\]$/, '') : login
    const url = 'https://github.com/' + (bot ? 'apps/' : '') + slug
    const avatar = avatar_url.split('?')[0]
    if (!Number.isSafeInteger(id) || !['Bot', 'User'].includes(type) || !/^[\w-]+$/.test(slug) ||
        url !== html_url || !/^https:\/\/avatars\.githubusercontent\.com\/(u|in)\/\d+$/.test(avatar)) {
      throw Error('GitHub 账号或头像地址异常，请核对贡献记录')
    }
    seen.add(id)
    const size = bot ? 32 : 48
    const image = `<img src="${avatar}?s=96" alt="@${login}" width="${size}" height="${size}"${bot ? ' align="middle"' : ''}>`
    const link = `<a href="${url}" title="@${login}">${image}${bot ? ' ' + login : ''}</a>`
    if (bot) bots.push(link)
    else people.push(link)
  }
  if (!people.length) throw Error('未读取到 GitHub 贡献者，保留现有名单')
  return { people, bots }
}

export function updateReadme(text, { people, bots }, english) {
  const from = text.indexOf(start)
  const to = text.indexOf(end)
  if (from < 0 || from !== text.lastIndexOf(start) || to <= from || to !== text.lastIndexOf(end)) {
    throw Error('README 贡献者标记缺失或重复')
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = [start, '<p>', ...people, '</p>']
  if (bots.length) {
    lines.push('', english ? '**Automation bots**' : '**自动化贡献者**', '', '<p>', bots.join('<br>' + eol), '</p>')
  }
  lines.push(end)
  const block = lines.join(eol)
  // A stale API response must not silently drop a previously credited account.
  for (const [avatar] of text.slice(from, to).matchAll(/https:\/\/avatars\.githubusercontent\.com\/(?:u|in)\/\d+\?/g)) {
    if (!block.includes(avatar)) throw Error('贡献名单减少，请核实账号变更或用 --pr 补入尚未统计的提交作者')
  }
  return text.slice(0, from) + block + text.slice(to + end.length)
}

function main() {
  const { values } = parseArgs({ options: { check: { type: 'boolean' }, pr: { type: 'string', multiple: true } } })
  const accounts = github('contributors')
  for (const number of values.pr ?? []) {
    if (!/^[1-9]\d*$/.test(number)) throw Error('请提供有效 PR 编号')
    accounts.push(...commitAuthors(number, github(`pulls/${number}/commits`)))
  }
  const list = profiles(accounts)
  const changes = []
  for (const name of readmes) {
    const file = new URL('../' + name, import.meta.url)
    const before = readFileSync(file, 'utf8')
    const after = updateReadme(before, list, name === 'README.en.md')
    if (before !== after) changes.push({ file, after })
  }
  console.log(`GitHub 贡献者 ${list.people.length} 人，机器人 ${list.bots.length} 个，需同步 ${changes.length} 份 README`)
  if (values.check && changes.length) throw Error('请运行 npm run contributors:update 并核对名单差异')
  for (const { file, after } of changes) writeFileSync(file, after)
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main()

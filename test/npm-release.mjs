// Standalone npm run test:release. Use the installed npm CLI and a loopback-only
// registry, with no inherited Git/npm config, credentials or connection settings.
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { checkRemote, packRelease, publishArgs, publishOnce } from '../scripts/release-npm.mjs'

const cli = process.env.npm_execpath
assert.ok(cli, 'Run npm run test:release')
const temp = mkdtempSync(join(tmpdir(), 'npm 发布测试-'))
const repo = join(temp, 'repo')
const linked = join(temp, 'linked')
const { name, scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const version = '1.9.100'
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: 'pipe' }).trim()
const npm = (...args) => promisify(execFile)(process.execPath, [cli, ...args], { cwd: linked, timeout: 30000 })
const uploads = []
const server = createServer(async (req, res) => {
  if (req.method === 'PUT' && req.url === '/' + name) {
    let body = ''
    for await (const chunk of req.setEncoding('utf8')) body += chunk
    uploads.push(JSON.parse(body))
    res.writeHead(202).end('{}')
  } else {
    res.writeHead(404).end('{}')
  }
})

try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const host = `127.0.0.1:${server.address().port}`
  const registry = `http://${host}/`
  for (const key of Object.keys(process.env)) {
    if (!/^(path|systemroot|comspec|pathext|windir)$/i.test(key)) delete process.env[key]
  }
  Object.assign(process.env, {
    HOME: temp, USERPROFILE: temp, TEMP: temp, TMP: temp, TMPDIR: temp,
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(temp, 'gitconfig'),
    npm_execpath: cli, npm_config_registry: registry, npm_config_cache: join(temp, 'cache'),
    npm_config_userconfig: join(temp, 'npmrc'), npm_config_globalconfig: join(temp, 'global-npmrc'),
    npm_config_update_notifier: 'false', npm_config_audit: 'false',
  })
  writeFileSync(process.env.npm_config_userconfig, `//${host}/:_authToken=loopback-fixture-only\n`)
  mkdirSync(join(repo, 'scripts'), { recursive: true })
  copyFileSync(new URL('../scripts/release-npm.mjs', import.meta.url), join(repo, 'scripts/release-npm.mjs'))
  const manifest = JSON.stringify({ name, version, files: ['lib'], scripts })
  writeFileSync(join(repo, 'package.json'), manifest)
  mkdirSync(join(repo, 'lib'))
  writeFileSync(join(repo, 'lib', '（1）.js'), 'export default true\n')
  git('init', '-q', '-b', 'master')
  git('config', 'user.email', 'release-test@example.invalid')
  git('config', 'user.name', 'release-test')
  git('add', '.')
  git('commit', '-qm', 'fixture')
  const gitHead = git('rev-parse', 'HEAD')
  git('worktree', 'add', '-q', '--detach', linked, gitHead)

  const pack = cwd => packRelease(cwd, mkdtempSync(join(temp, 'pack-')))
  const regular = pack(repo)
  const candidate = pack(linked)
  assert.equal(regular.integrity, candidate.integrity)
  assert.equal(candidate.gitHead, gitHead)
  assert.deepEqual(candidate.files.map(x => x.path).sort(), ['lib/（1）.js', 'package.json'])
  assert.equal(readFileSync(join(linked, 'package.json'), 'utf8'), manifest)
  assert.match((await npm('run', 'release:npm')).stdout, new RegExp(gitHead))
  await assert.rejects(npm('publish', '--dry-run', '--registry=' + registry), e => e.stderr.includes('npm run release:npm'))
  const alias = join(temp, 'alias')
  symlinkSync(linked, alias, process.platform === 'win32' ? 'junction' : 'dir')
  const preview = await promisify(execFile)(process.execPath, [join(alias, 'scripts/release-npm.mjs')], { cwd: alias })
  assert.match(preview.stdout, new RegExp(gitHead))
  assert.throws(() => checkRemote(linked, candidate, repo), /master/)
  git('tag', '-a', 'v' + version, '-m', 'release')
  checkRemote(linked, candidate, repo)
  writeFileSync(join(repo, 'untracked'), 'local')
  assert.throws(() => pack(repo), /干净/)
  git('commit', '--allow-empty', '-qm', 'later')
  assert.throws(() => checkRemote(linked, candidate, repo), /master/)

  // The registry may acknowledge the PUT before serving either the version or latest.
  let polls = 0
  const read = async ref => {
    if (ref === 'latest' && polls < 4) return { version: '1.9.99' }
    if (!uploads.length || (ref === version && ++polls === 1)) return null
    if (polls === 2) throw Object.assign(Error('temporarily unavailable'), { httpStatus: 503 })
    if (ref === 'latest' && polls === 4) throw new TypeError('fetch failed')
    if (ref === 'latest' && polls === 5) throw Object.assign(Error('not visible'), { httpStatus: 404 })
    return uploads[0].versions[version]
  }
  const send = () => npm(...publishArgs(candidate.file, registry))
  await publishOnce(candidate, send, read, async () => {})
  const uploaded = uploads[0]
  const published = uploaded.versions[version]
  assert.equal(published.gitHead, gitHead)
  assert.equal(published.dist.integrity, candidate.integrity)
  assert.equal(uploaded['dist-tags'].latest, version)
  assert.deepEqual(Buffer.from(Object.values(uploaded._attachments)[0].data, 'base64'), readFileSync(candidate.file))
  await publishOnce(candidate, send, read)
  await publishOnce(candidate, null, read)
  for (const [change, pattern] of [[{ gitHead: undefined }, /gitHead/], [{ gitHead: '0'.repeat(40) }, /gitHead/], [{ dist: {} }, /SHA-512/]]) {
    await assert.rejects(publishOnce(candidate, send, async () => ({ ...published, ...change })), pattern)
  }
  await assert.rejects(publishOnce(candidate, send, async ref => ref === 'latest' ? { version: '1.10.0' } : null), /latest/)
  await assert.rejects(publishOnce(candidate, null, async () => null), /--verify/)
  const timeout = () => { throw Object.assign(Error('timeout'), { name: 'TimeoutError' }) }
  await assert.rejects(publishOnce(candidate, send, timeout), /timeout/)
  let attempts = 0
  await assert.rejects(publishOnce(candidate, () => { attempts++ }, async ref => {
    if (attempts) timeout()
    return ref === 'latest' ? { version: '1.9.99' } : null
  }, async () => {}), /--verify/)
  assert.equal(attempts, 1)
  assert.equal(uploads.length, 1)
  console.log('[ok] npm gitHead, clean checkout, linked worktree, remote refs, tarball PUT, delayed visibility and read-only verification')
} finally {
  server.close()
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
}

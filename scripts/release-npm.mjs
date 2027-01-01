#!/usr/bin/env node
// npm run release:npm [-- --publish | --verify]. No registry writes by default.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(import.meta.url)
const root = dirname(dirname(here))
const name = 'dsh-cost-meter'
const registry = 'https://registry.npmjs.org/'
const upstream = 'https://github.com/Han-1413141/dsh-cost-meter.git'
const verifyHint = '请用 npm run release:npm -- --verify 只读复查，勿重复上传。'

function run(cwd, command, args, env = process.env) {
  return execFileSync(command, args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024 }).trim()
}

function npm(cwd, ...args) {
  if (!process.env.npm_execpath) throw Error('请通过 npm run release:npm 运行')
  return run(cwd, process.execPath, [process.env.npm_execpath, ...args, '--loglevel=error'])
}

export function publishArgs(file, target = registry) {
  return ['publish', file, '--access=public', '--registry=' + target, '--tag=latest', '--fetch-retries=0', '--ignore-scripts']
}

const git = (cwd, ...args) => run(cwd, 'git', args)
const digest = file => 'sha512-' + createHash('sha512').update(readFileSync(file)).digest('base64')

export function packRelease(cwd, temp) {
  if (git(cwd, 'status', '--porcelain', '--untracked-files=normal')) throw Error('请使用干净的工作树')
  const gitHead = git(cwd, 'rev-parse', '--verify', 'HEAD^{commit}')
  if (!/^[a-f0-9]{40}$/.test(gitHead)) throw Error('无法确认 Git 提交号')

  // npm can skip gitHead when .git is a linked worktree pointer. Export exactly
  // this commit, including committed build outputs, never the caller's local files.
  const stage = join(temp, 'source')
  mkdirSync(stage)
  const env = { ...process.env, GIT_INDEX_FILE: join(temp, 'index') }
  run(cwd, 'git', ['read-tree', gitHead], env)
  run(cwd, 'git', ['-c', 'core.autocrlf=false', '-c', 'core.eol=lf', 'checkout-index', '--all',
    '--prefix=' + stage.replaceAll('\\', '/') + '/'], env)
  const manifest = join(stage, 'package.json')
  const pkg = JSON.parse(readFileSync(manifest, 'utf8'))
  const { version } = pkg
  if (pkg.name !== name || !/^\d+\.\d+\.\d+$/.test(version) || pkg.publishConfig || pkg.gitHead) {
    throw Error('请检查包名、版本和发布配置，源码中不要固定 gitHead')
  }
  writeFileSync(manifest, JSON.stringify({ ...pkg, gitHead }, null, 2) + '\n')
  const [pack] = JSON.parse(npm(stage, 'pack', '--offline', '--ignore-scripts', '--json', '--pack-destination', temp))
  // Windows tar can lose characters outside the active code page in argv.
  // Node sets the Unicode working directory, so tar only needs an ASCII name.
  const filename = `${name}-${version}.tgz`
  const file = join(temp, filename)
  const packed = JSON.parse(run(temp, 'tar', ['-xOf', filename, 'package/package.json']))
  if (packed.name !== name || packed.version !== version || packed.gitHead !== gitHead || digest(file) !== pack.integrity) {
    throw Error('待发布压缩包的名称、版本、gitHead 或 SHA-512 校验失败')
  }
  return { file, version, gitHead, integrity: pack.integrity, files: pack.files }
}

export function checkRemote(cwd, { version, gitHead }, repository = upstream) {
  const tag = `refs/tags/v${version}`
  const master = 'refs/heads/master'
  const refs = git(cwd, 'ls-remote', '--exit-code', repository, master, tag, tag + '^{}')
  const remote = new Map(refs.split('\n').map(line => line.trim().split('\t').reverse()))
  if (git(cwd, 'rev-parse', 'HEAD') !== gitHead || remote.get(master) !== gitHead ||
      (remote.get(tag + '^{}') ?? remote.get(tag)) !== gitHead) {
    throw Error(`HEAD、官方仓库 master 和 v${version} 必须指向同一提交`)
  }
}

async function readRegistry(version) {
  const response = await fetch(registry + name + '/' + version, { signal: AbortSignal.timeout(15000), cache: 'no-store' })
  if (response.status === 404 && version !== 'latest') return null
  if (!response.ok) throw Object.assign(Error(`npm 查询失败 HTTP ${response.status}`), { httpStatus: response.status })
  const pkg = await response.json()
  if (pkg.name !== name || !pkg.version || (version !== 'latest' && pkg.version !== version)) throw Error('npm 返回的包名或版本异常')
  return pkg
}

// Never retry a PUT. After a possible HTTP 202, tolerate temporary GET failures
// and propagation delay, but fail immediately on a mismatching manifest.
async function readBack(read, ref) {
  try {
    return await read(ref)
  } catch (error) {
    const status = error.httpStatus
    if ([404, 408, 429].includes(status) || status >= 500 || error instanceof TypeError || error.name === 'TimeoutError') return null
    throw Error(`npm 回查失败。${verifyHint}`, { cause: error })
  }
}

export async function publishOnce(candidate, upload, read = readRegistry, wait = sleep) {
  const { version, gitHead, integrity } = candidate
  const existing = await read(version)
  const sending = !existing && Boolean(upload)
  if (sending) {
    const latest = (await read('latest')).version
    if (latest.localeCompare(version, 'en', { numeric: true }) >= 0) throw Error(`目标版本须高于 npm latest ${latest}`)
    try {
      await upload()
    } catch (error) {
      const code = String(error.stderr ?? '').match(/\bE(?:401|403|OTP|PUBLISHCONFLICT|TIMEDOUT)\b/)?.[0]
      console.warn(`npm publish 未确认成功 ${code ?? ''}，正在回查注册表。${verifyHint}`)
      if (code === 'E401' || code === 'E403' || code === 'EOTP') {
        if (!await readBack(read, version)) throw Error(`发布认证失败 ${code}，请核对 npm 账号与权限。${verifyHint}`)
      }
    }
  }
  const attempts = sending ? 41 : 1
  for (let i = 0; i < attempts; i++) {
    if (i) await wait(15000)
    const pkg = sending ? await readBack(read, version) : existing
    if (!pkg) continue
    if (pkg.gitHead !== gitHead) throw Error(`${name}@${version} 已存在，gitHead ${pkg.gitHead ?? '缺失'}，预期 ${gitHead}。禁止重发。`)
    if (pkg.dist?.integrity !== integrity) throw Error('已发布包的 SHA-512 与候选包不符，禁止重发')
    if ((await readBack(read, 'latest'))?.version === version) {
      console.log(`已核验 npm ${name}@${version}、gitHead、SHA-512 和 latest`)
      return
    }
  }
  throw Error(`尚未确认 ${name}@${version} 及 latest。${verifyHint}`)
}

async function main(args) {
  const mode = args[0] ?? '--dry-run'
  if (args.length > 1 || !['--dry-run', '--publish', '--verify'].includes(mode)) {
    throw Error('用法 npm run release:npm [-- --dry-run | --publish | --verify]')
  }
  const temp = mkdtempSync(join(tmpdir(), 'dsh-npm-'))
  try {
    const candidate = packRelease(root, temp)
    const { file, version, gitHead, integrity, files } = candidate
    console.log(`${name}@${version}  ${files.length} 个文件\ngitHead ${gitHead}\n${integrity}`)
    if (mode === '--dry-run') {
      console.log(files.map(entry => entry.path).join('\n'))
      return
    }
    if (mode === '--verify') return await publishOnce(candidate)
    checkRemote(root, candidate)
    if (npm(root, 'whoami', '--registry=' + registry) !== 'smallsun') throw Error('请核对 npm 发布账号')
    if (digest(file) !== integrity) throw Error('压缩包在核验后发生变化')
    await publishOnce(candidate, () => npm(root, ...publishArgs(file)))
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(here)) {
  main(process.argv.slice(2)).catch(error => {
    // Do not relay subprocess output (credentials or credential-bearing URLs).
    console.error(error.status == null ? error.message : '发布子命令失败，请检查 Git、tar、npm 和发布权限。')
    process.exitCode = 1
  })
}

import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, chmodSync } from 'node:fs'
import { join, dirname, resolve, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import {
  parseBailianUsage, queryBailianCli, checkBailianAuth, loginBailianCli,
  BAILIAN_TOKEN_PLAN_ARGS, BAILIAN_CODING_PLAN_ARGS, BAILIAN_TOKEN_PLAN_RAW_ARGS, BAILIAN_AUTH_STATUS_ARGS, BAILIAN_LOGIN_ARGS,
} from '../lib/bailian-cli.js'
import { resolveNpmCli } from '../lib/cli-bridge.js'
import { withBailianLocation } from '../lib/bailian-windows.js'
import { applyConfigPatch, sanitizeConfig } from '../lib/store.js'
import { TYPERT } from '../lib/typert.host.js'
import { apply } from '../lib/index.js'

// ── 解析器:真实形态(本机实测 bl usage coding-plan 2.0.1)与合并规则 ──
const codingPayload = {
  per5Hour: { usedQuota: 0, totalQuota: 6000, resetTime: 1790094288000, percentage: 0 },
  perWeek: { usedQuota: 900, totalQuota: 45000, resetTime: 1790524800000, percentage: 0.02 },
  perBillMonth: { usedQuota: 77, totalQuota: 90000, resetTime: 1792252800000, percentage: 0.0008555555555555556 },
  instanceType: 'pro',
}
const windows = parseBailianUsage({ token: {}, coding: codingPayload }, 'en').windows
assert.equal(windows.fiveHour.percent, 0)
assert.equal(windows.fiveHour.resetsAt, new Date(1790094288000).toISOString(), 'epoch ms resetTime becomes ISO')
assert.equal(windows.weekly.percent, 2)
assert.equal(windows.monthly.percent, 0.085556, 'CLI ratios preserve sub-tenth percentage readings')
assert.equal(windows.monthly.resetsAt, new Date(1792252800000).toISOString())
assert.equal(windows.source.text, 'Coding Plan (pro) (CLI)')

// #256: 月额度个人版只返回 per1Month*，不能判为未订阅。
const monthlyPayload = { per1MonthPercentage: 0.2074571325490196, per1MonthResetTime: 1792771200000 }
const personal = parseBailianUsage({ token: monthlyPayload, coding: {} }).windows
assert.deepEqual(personal.monthly, { percent: 20.745713, resetsAt: '2026-10-23T16:00:00.000Z' })
assert.equal(personal.fiveHour, undefined)
assert.equal(personal.weekly, undefined)
assert.equal(personal.source.text, 'Token Plan (CLI)')
assert.deepEqual(parseBailianUsage({ token: { per1MonthPercentage: 0, per1MonthResetTime: 0 } }).windows.monthly, { percent: 0, resetsAt: '' })
assert.equal(parseBailianUsage({ token: { per1MonthPercentage: 1.1 } }).windows.monthly.percent, 100)
assert.equal(parseBailianUsage({ token: monthlyPayload, coding: codingPayload }).windows.monthly.percent, 20.745713, 'Token Plan wins the shared monthly window')
for (const value of [null, -1, Infinity, '0.2']) assert.throws(() => parseBailianUsage({ token: { per1MonthPercentage: value } }), { code: 'invalid' })
assert.throws(() => parseBailianUsage({ token: { ...monthlyPayload, per1MonthResetTime: 1e30 } }), { code: 'invalid' })

// Token Plan 优先同名窗口，Coding Plan 补全其余窗口；来源行合并。
const merged = parseBailianUsage({
  token: { per5HourPercentage: 0.55, per5HourResetTime: 0 },
  coding: codingPayload,
}).windows
assert.equal(merged.fiveHour.percent, 55, 'Token Plan wins the shared 5h window')
assert.equal(merged.fiveHour.resetsAt, '', 'zero resetTime renders no boundary')
assert.equal(merged.weekly.percent, 2, 'Coding Plan fills the unshared window')
assert.equal(merged.monthly.percent, 0.085556)
assert.equal(merged.source.text, 'Token Plan + Coding Plan (pro) (CLI)')

// percentage 缺失按 used/total 推算;上限为 0/缺失的窗口跳过;无 instanceType 时来源降级。
const derived = parseBailianUsage({ token: null, coding: {
  per5Hour: { usedQuota: 5, totalQuota: 0, percentage: 100 },
  perWeek: { usedQuota: 450, totalQuota: 45000 },
} }).windows
assert.equal(derived.fiveHour, undefined, 'unbounded window produces no percent')
assert.equal(derived.weekly.percent, 1, 'percentage derived from used/total')
assert.equal(derived.source.text, 'Coding Plan (CLI)')

// 非法形态 → invalid;双空 → unavailable(soft)。
for (const bad of [
  { token: [], coding: null },
  { token: 'x', coding: null },
  { token: { per5HourPercentage: 'no' }, coding: null },
  { token: null, coding: { perWeek: [1] } },
]) assert.throws(() => parseBailianUsage(bad, 'en'), { code: 'invalid' })
for (const bad of [null, '', true, -1, Infinity, '0.5']) {
  assert.throws(() => parseBailianUsage({ token: { per5HourPercentage: bad } }), { code: 'invalid' })
}
assert.equal(parseBailianUsage({ token: { per1WeekPercentage: 0 }, coding: [] }).windows.weekly.percent, 0)
assert.equal(parseBailianUsage({ token: 'bad', coding: codingPayload }).windows.weekly.percent, 2, 'Invalid source cannot hide a valid subscription')
assert.throws(() => parseBailianUsage({ token: { per5HourPercentage: 0.5, per5HourResetTime: 1e30 } }), { code: 'invalid' })
assert.equal(parseBailianUsage({ token: { per5HourPercentage: 0.5, per1WeekPercentage: 1 } }).windows.fiveHour.percent, 50)
for (const empty of [{ token: {}, coding: {} }, { token: null, coding: null }, { token: {}, coding: { instanceType: 'pro' } }]) {
  assert.throws(() => parseBailianUsage(empty, 'en'), e => e.code === 'unavailable' && e.soft === true)
}

// ── 配置三态:local / cli / bailian ──
assert.equal(sanitizeConfig({ codingPlans: { qwen: { quotaSource: 'bailian' } } }).codingPlans.qwen.quotaSource, 'bailian')
assert.equal(applyConfigPatch(sanitizeConfig({}), { codingPlans: { qwen: { quotaSource: 'bailian' } } }).config.codingPlans.qwen.quotaSource, 'bailian')
for (const value of [undefined, null, 'BAILIAN', 'bailian ', 'auto', 1, true]) {
  assert.equal(sanitizeConfig({ codingPlans: { qwen: { quotaSource: value } } }).codingPlans.qwen.quotaSource, 'local')
}

// ── 真实子进程:合成 npm 布局的 bailian-cli 包(路径含 shell 元字符) ──
const root = mkdtempSync(join(tmpdir(), 'cm-bailian-'))
const bin = join(root, 'CLI 空格 & percent%')
const pkg = join(bin, 'node_modules', 'bailian-cli')
const entry = join(pkg, 'dist', 'bailian.mjs')
const fixture = join(root, 'response.json'), calls = join(root, 'calls.jsonl')
const aliases = join(root, 'aliases.jsonl')
const env = { ...process.env, PATH: bin, BAILIAN_CONFIG_DIR: join(root, 'test-profile') }
for (const key of Object.keys(env)) {
  if (['PATH', 'BAILIAN_CONFIG_DIR'].includes(key.toUpperCase()) && key !== key.toUpperCase()) delete env[key]
}
const options = { env }
const DEFAULT = () => ({ token: { payload: {} }, tokenRaw: { payload: {} }, coding: { payload: codingPayload }, auth: { payload: { authenticated: true, console: { masked: 'synthetic-console', source: 'config' } } }, login: {} })
const setResponse = value => writeFileSync(fixture, JSON.stringify({ ...DEFAULT(), ...value }))
const readCalls = () => existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) : []
const count = () => readCalls().length
const until = async predicate => {
  for (let i = 0; i < 400; i++) { if (predicate()) return; await delay(10) }
  throw new Error('fixture condition timed out')
}
const savedEnv = { PATH: process.env.PATH, DSH_HOME: process.env.DSH_HOME, BAILIAN_CONFIG_DIR: process.env.BAILIAN_CONFIG_DIR }
const cleanups = []
let cancelQueries
try {
  mkdirSync(dirname(entry), { recursive: true })
  writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'bailian-cli', type: 'module', bin: { bl: 'dist/bailian.mjs', bailian: 'dist/bailian.mjs' } }))
  // 毒 shim:Windows 解析绝不能落到 npm 的 .cmd/.ps1 包装脚本上。
  writeFileSync(join(bin, 'bl.cmd'), '@echo SHOULD_NOT_EXECUTE_THIS_SHIM\r\nexit /b 99\r\n')
  const program = `import fs from 'node:fs';
import path from 'node:path';
const config = JSON.parse(fs.readFileSync(${JSON.stringify(fixture)}, 'utf8'));
const which = process.argv[2] === 'auth' ? (process.argv[3] === 'status' ? 'auth' : 'login') : process.argv[2] === 'console' ? 'tokenRaw' : process.argv.includes('token-plan') ? 'token' : 'coding';
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(process.argv.slice(2)) + '\\n');
const spec = config[which] ?? {};
if (config.expectedDir) {
  const dir = Object.entries(process.env).find(([k]) => k.toUpperCase() === 'BAILIAN_CONFIG_DIR')?.[1];
  // #748: bl.exe fails even with an ASCII *relative* name under a non-ASCII cwd.
  if (!dir || !path.isAbsolute(dir) || /[^\\x00-\\x7f]/.test(path.resolve(dir))) {
    process.stderr.write('EPERM: operation not permitted, mkdtemp SECRET/config.json.lock.XXXXXX\\n');
    process.exit(1);
  }
  if (config.exactDir && dir !== config.expectedDir) process.exit(1);
  if (dir !== config.expectedDir) fs.appendFileSync(${JSON.stringify(aliases)}, JSON.stringify(dir) + '\\n');
  if (which === 'login') fs.mkdirSync(dir, { recursive: true });
  if (fs.realpathSync.native(dir) !== fs.realpathSync.native(config.expectedDir)) process.exit(1);
  if (path.basename(config.expectedDir) === '.bailian' && !fs.lstatSync(dir).isDirectory()) process.exit(1);
  if (config.save && !spec.exit) {
    const file = path.join(dir, 'config.json');
    if (which === 'login') {
      const lock = fs.mkdtempSync(file + '.lock.');
      try {
        const before = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
        fs.writeFileSync(file + '.tmp', JSON.stringify({ ...before, session: 'renewed' }));
        fs.renameSync(file + '.tmp', file);
      } finally { fs.rmdirSync(lock); }
    } else if (JSON.parse(fs.readFileSync(file, 'utf8')).session !== 'renewed') process.exit(3);
  }
}
if (which === 'login' && config.oldCli && process.argv.includes('--no-browser')) {
  process.stderr.write('Unknown flag --no-browser\\n'); process.exit(2);
}
if (spec.lines) {
  for (const part of spec.lines) { process.stderr.write(part); await new Promise(r => setTimeout(r, 10)); }
  if (spec.opened) {
    for (let i = 0; i < 100 && !fs.existsSync(spec.opened); i++) await new Promise(r => setTimeout(r, 10));
    if (!fs.existsSync(spec.opened)) process.exit(1);
  }
}
if (which === 'coding' && config.tokenFinished && !fs.existsSync(config.tokenFinished)) process.exit(3);
if (spec.wait) await new Promise(r => setTimeout(r, spec.wait));
if (spec.stdin) await new Promise(r => { process.stdin.on('end', r); process.stdin.resume(); });
if (spec.stderr) process.stderr.write(spec.stderr);
if (spec.exit) process.exit(spec.exit);
if (which === 'token' && config.tokenFinished) fs.writeFileSync(config.tokenFinished, 'done');
if (which === 'login' && config.afterLogin) { config.auth = { payload: config.afterLogin }; fs.writeFileSync(${JSON.stringify(fixture)}, JSON.stringify(config)); }
process.stdout.write(spec.raw ?? JSON.stringify(spec.payload ?? {}));
`
  writeFileSync(entry, program)
  writeFileSync(join(bin, 'bl'), `#!${process.execPath}\nimport(${JSON.stringify(pathToFileURL(entry).href)});\n`)
  chmodSync(join(bin, 'bl'), 0o755)

  // resolve:npm 布局 → Node 直跑入口;相对/空 PATH 拒绝;Unix 走裸 bl。
  const command = await resolveNpmCli({ packageName: 'bailian-cli', binName: 'bl', env, platform: 'win32' })
  assert.equal(command.file, process.execPath)
  assert.deepEqual(command.args, [entry])
  assert.equal(await resolveNpmCli({ packageName: 'bailian-cli', binName: 'bl', env: { PATH: '.;' }, platform: 'win32' }), null)
  assert.deepEqual(await resolveNpmCli({ packageName: 'bailian-cli', binName: 'bl', env, platform: 'linux' }), { file: join(bin, 'bl'), args: [] })

  setResponse({ token: { wait: 500 }, tokenFinished: join(root, 'token-finished') })
  const first = await queryBailianCli('en', options)
  assert.equal(first.windows.source.text, 'Coding Plan (pro) (CLI)')
  const argvs = readCalls()
  assert.equal(argvs.length, 2, 'one query runs both read-only subcommands')
  assert.deepEqual(argvs, [BAILIAN_TOKEN_PLAN_ARGS, BAILIAN_CODING_PLAN_ARGS])

  setResponse({ token: { payload: monthlyPayload }, coding: { payload: {} } })
  const monthlyQuery = await queryBailianCli('en', options)
  assert.deepEqual(monthlyQuery.windows.monthly, personal.monthly, 'real CLI process preserves the monthly-only payload')
  assert.equal(monthlyQuery.windows.source.text, 'Token Plan (CLI)')

  // CLI 2.1.0 drops monthly fields from its normal command; the fixed raw
  // console query recovers all official response envelopes without model calls.
  for (const payload of [monthlyPayload, { data: monthlyPayload }, { data: { data: monthlyPayload } }, { data: { DataV2: { data: { data: monthlyPayload } } } }]) {
    setResponse({ token: { payload: {} }, coding: { payload: {} }, tokenRaw: { payload } })
    const fallbackStart = count(), recovered = await queryBailianCli('en', options)
    assert.deepEqual(recovered.windows.monthly, personal.monthly)
    assert.equal(count(), fallbackStart + 3, 'empty normal quota triggers one bounded fallback')
    assert.deepEqual(readCalls().at(-1), BAILIAN_TOKEN_PLAN_RAW_ARGS, 'only the fixed read-only quota API is invoked')
  }
  for (const [tokenRaw, code] of [[{ exit: 3, stderr: 'SECRET_RAW_AUTH' }, 'auth'], [{ raw: 'SECRET_RAW_INVALID' }, 'invalid'], [{ payload: { data: { per1MonthPercentage: 'SECRET_BAD_RATIO' } } }, 'invalid'], [{ wait: 5000 }, 'timeout']]) {
    setResponse({ token: { payload: {} }, coding: { payload: {} }, tokenRaw })
    await assert.rejects(queryBailianCli('en', { ...options, timeoutMs: 1500 }), e => e.code === code && !e.message.includes('SECRET'))
  }
  setResponse({ token: { payload: {} }, coding: { payload: {} }, tokenRaw: { wait: 5000 } })
  const fallbackAbort = new AbortController(), fallbackStart = count()
  const fallbackPending = queryBailianCli('en', { ...options, signal: fallbackAbort.signal })
  await until(() => count() >= fallbackStart + 3)
  fallbackAbort.abort()
  await assert.rejects(fallbackPending, { name: 'AbortError' })

  // 单命令失败 → 另一来源作答;双命令失败 → 分类错误且绝不回吐子进程输出。
  setResponse({ token: { exit: 1, stderr: 'SECRET_TOKEN_OUTPUT' } })
  assert.equal((await queryBailianCli('en', options)).windows.source.text, 'Coding Plan (pro) (CLI)')
  setResponse({ token: { exit: 1, stderr: 'SECRET_A' }, coding: { exit: 1, stderr: 'SECRET_B' } })
  await assert.rejects(queryBailianCli('en', options), e => e.code === 'failed' && !JSON.stringify(e).includes('SECRET') && !e.message.includes('SECRET'))
  setResponse({ token: { raw: 'SECRET_INVALID' }, coding: { raw: 'SECRET_INVALID' } })
  await assert.rejects(queryBailianCli('en', { ...options, maxBuffer: 2048 }), e => e.code === 'invalid' && !JSON.stringify(e).includes('SECRET'))
  setResponse({ token: { raw: 'x'.repeat(10000) }, coding: { raw: 'x'.repeat(10000) } })
  await assert.rejects(queryBailianCli('en', { ...options, maxBuffer: 2048 }), e => e.code === 'invalid' && !JSON.stringify(e).includes('SECRET'))
  // 超时:双命令都超时 → timeout;单边超时 → 另一来源仍作答。
  setResponse({ token: { wait: 1000 }, coding: { wait: 1000 } })
  await assert.rejects(queryBailianCli('en', { ...options, timeoutMs: 100 }), { code: 'timeout' })
  // Allow a healthy Node child to start on a busy Windows host, while the other
  // command still exceeds the deadline. This tests partial timeout, not CPU speed.
  setResponse({ token: { wait: 5000 }, coding: { payload: codingPayload } })
  assert.equal((await queryBailianCli('en', { ...options, timeoutMs: 1500 })).windows.source.text, 'Coding Plan (pro) (CLI)')
  // 取消与缺失。
  setResponse({ token: { wait: 1000 }, coding: { wait: 1000 } })
  const controller = new AbortController()
  const cancellation = queryBailianCli('en', { ...options, signal: controller.signal })
  controller.abort()
  await assert.rejects(cancellation)
  await assert.rejects(queryBailianCli('en', { env: { PATH: '.;' }, platform: 'win32' }), e => e.code === 'missing' && e.soft === true)

  // OpenAPI credentials can authorize quota queries without a console session.
  const openApiStatus = { authenticated: true, openapi: { source: 'config' } }
  setResponse({ auth: { payload: openApiStatus } })
  assert.deepEqual(await checkBailianAuth('en', options), { authenticated: true })
  setResponse({ auth: { payload: { authenticated: false } } })
  assert.deepEqual(await checkBailianAuth('en', options), { authenticated: false })
  setResponse({ auth: { payload: { authenticated: true, api_key: { masked: 'SECRET_API_ONLY' } } } })
  assert.deepEqual(await checkBailianAuth('en', options), { authenticated: false })
  setResponse({})
  assert.deepEqual(await checkBailianAuth('en', options), { authenticated: true })
  assert.deepEqual(readCalls().at(-1), BAILIAN_AUTH_STATUS_ARGS)
  for (const auth of [{ payload: {} }, { raw: 'SECRET_NOT_JSON' }, { exit: 1, stderr: 'SECRET_STATUS' }]) {
    setResponse({ auth })
    await assert.rejects(checkBailianAuth('en', options), e => ['failed', 'invalid'].includes(e.code) && !JSON.stringify(e).includes('SECRET') && !e.message.includes('SECRET'))
  }
  setResponse({ auth: { wait: 5000 } })
  await assert.rejects(checkBailianAuth('en', { ...options, timeoutMs: 100 }), { code: 'timeout' })

  setResponse({ auth: { payload: { authenticated: false } }, login: { raw: 'SECRET_LOGIN_OUTPUT', stdin: true }, afterLogin: DEFAULT().auth.payload })
  const loginStart = count()
  assert.deepEqual(await loginBailianCli('en', options), { ok: true, message: '' })
  const windowsLogin = [...BAILIAN_LOGIN_ARGS, '--no-browser']
  const loginArgs = process.platform === 'win32' ? windowsLogin : BAILIAN_LOGIN_ARGS
  assert.deepEqual(readCalls().slice(loginStart), [loginArgs, BAILIAN_AUTH_STATUS_ARGS])

  // #748: exercise the Windows npm layout on every platform. A callback must
  // open while bl is waiting. Never open a real browser or emit its state.
  const home = join(root, '中文用户名 & 空格'), configDir = join(home, '.bailian')
  mkdirSync(home, { recursive: true })
  const checkReleased = () => {
    const paths = readFileSync(aliases, 'utf8').trim().split('\n').map(line => JSON.parse(line))
    for (const path of paths) assert.ok(!existsSync(path), 'temporary profile alias released')
  }
  const opened = join(root, 'opened')
  const url = 'https://bailian.console.aliyun.com/console-login?notice=127.0.0.1:4084?state=' + 'ab'.repeat(16)
  const winEnv = { ...env }
  for (const key of Object.keys(winEnv)) if (['USERPROFILE', 'BAILIAN_CONFIG_DIR'].includes(key.toUpperCase())) delete winEnv[key]
  winEnv.USERPROFILE = home
  const urls = []
  const win = { env: winEnv, platform: 'win32', openBrowser: link => { urls.push(link); writeFileSync(opened, '') } }
  const winStart = count()
  setResponse({ expectedDir: configDir, save: true, login: { lines: [
    'SECRET_DO_NOT_DISPLAY\n', url.replace('aliyun.com', 'aliyun.com.invalid') + '\n',
    url.replace('127.0.0.1', 'example.com') + '\n', url.replace('4084', '65536') + '\n',
    url + '&redirect=elsewhere\n', url + "'\n", url.slice(0, 45), url.slice(45) + '\r\n' + url + '\n',
  ], opened } })
  assert.equal((await loginBailianCli('zh', win)).ok, true)
  assert.deepEqual(urls, [url])
  assert.deepEqual(JSON.parse(readFileSync(join(configDir, 'config.json'), 'utf8')), { session: 'renewed' })
  assert.equal((await queryBailianCli('zh', win)).windows.weekly.percent, 2)
  checkReleased()
  assert.deepEqual(readCalls().slice(winStart), [windowsLogin, BAILIAN_AUTH_STATUS_ARGS, BAILIAN_TOKEN_PLAN_ARGS, BAILIAN_CODING_PLAN_ARGS])
  assert.equal(winEnv.BAILIAN_CONFIG_DIR, undefined)
  const firstLogin = url.replace('bailian.console.aliyun.com', 'modelstudio.console.alibabacloud.com') + '&needapikey=true'
  setResponse({ login: { lines: [firstLogin + '&extra=bad\n', firstLogin + '\n'] } })
  assert.equal((await loginBailianCli('en', win)).ok, true)
  assert.deepEqual(urls, [url, firstLogin])
  const customDir = join(root, 'config')
  mkdirSync(customDir)
  setResponse({ expectedDir: customDir, oldCli: true, exactDir: !/[^\x00-\x7f]/.test(customDir) })
  assert.equal((await loginBailianCli('en', { ...win, env: { ...winEnv, BAILIAN_CONFIG_DIR: customDir } })).ok, true)
  assert.deepEqual(readCalls().slice(-3), [windowsLogin, BAILIAN_LOGIN_ARGS, BAILIAN_AUTH_STATUS_ARGS])
  const customProfile = join(home, 'plan')
  mkdirSync(customProfile)
  const customFile = join(customProfile, 'config.json')
  writeFileSync(customFile, JSON.stringify({ language: 'zh-CN', session: 'expired' }))
  const custom = { ...win, env: { ...winEnv, Bailian_Config_Dir: relative(process.cwd(), customProfile) } }
  setResponse({ expectedDir: customProfile, save: true, token: { payload: {} }, coding: { payload: {} }, tokenRaw: { payload: monthlyPayload } })
  await assert.rejects(queryBailianCli('en', custom), { code: 'auth' })
  assert.equal((await loginBailianCli('en', custom)).ok, true)
  assert.deepEqual(JSON.parse(readFileSync(customFile, 'utf8')), { language: 'zh-CN', session: 'renewed' })
  assert.deepEqual((await queryBailianCli('en', custom)).windows.monthly, personal.monthly)
  checkReleased()
  setResponse({ expectedDir: configDir, login: { lines: [url + '\n'], wait: 5000 } })
  await assert.rejects(loginBailianCli('en', { ...win, openBrowser: async () => { throw new Error(url) } }),
    e => e.code === 'loginBrowser' && !e.message.includes('state=') && !JSON.stringify(e).includes('state='))
  checkReleased()
  const abort = new AbortController()
  await assert.rejects(loginBailianCli('en', { ...win, signal: abort.signal, openBrowser: () => abort.abort() }), { name: 'AbortError' })
  checkReleased()
  setResponse({ expectedDir: configDir, login: { exit: 1, stderr: 'EPERM: operation not permitted, mkdtemp SECRET/config.json.lock.XXXXXX\n' } })
  await assert.rejects(loginBailianCli('zh', win), e => e.code === 'loginConfig' && !e.message.includes('SECRET'))
  checkReleased()
  assert.deepEqual(JSON.parse(readFileSync(join(configDir, 'config.json'), 'utf8')), { session: 'renewed' })
  // No ASCII temp root: allow a Unicode-capable CLI to try its original
  // profile once. A real CLI failure must not start a second authorization.
  const restricted = { platform: 'win32', env: { USERPROFILE: home, TEMP: home, TMP: home, SystemRoot: home } }
  let attempts = 0
  await assert.rejects(withBailianLocation(restricted, ({ env }) => {
    attempts++
    assert.equal(env.BAILIAN_CONFIG_DIR, configDir)
    throw new Error('login failed')
  }, { login: true }), /login failed/)
  assert.equal(attempts, 1)
  // A non-ASCII final component needs a direct alias for console login.
  // OAuth checks on subsequent reads must still see the real directory.
  const unicodeDir = join(home, '配置')
  const unicodeOptions = { ...win, env: { ...winEnv, BAILIAN_CONFIG_DIR: unicodeDir } }
  let alias
  await withBailianLocation(unicodeOptions, ({ env }) => {
    alias = env.BAILIAN_CONFIG_DIR
    assert.doesNotMatch(alias, /[^\x00-\x7f]/)
    writeFileSync(join(alias, 'marker'), 'same profile')
  }, { login: true })
  assert.equal(existsSync(alias), false)
  assert.equal(readFileSync(join(unicodeDir, 'marker'), 'utf8'), 'same profile')
  await withBailianLocation(unicodeOptions, ({ env }) => assert.equal(env.BAILIAN_CONFIG_DIR, unicodeDir))
  setResponse({ auth: { payload: { authenticated: true, api_key: {} } } })
  await assert.rejects(loginBailianCli('en', options), { code: 'auth' })
  for (const locale of ['zh', 'en']) {
    setResponse({ login: { exit: 1, stderr: 'SECRET_RAW_LOGIN_ERROR' } })
    await assert.rejects(loginBailianCli(locale, options), e => e.code === 'loginFailed' && !JSON.stringify(e).includes('SECRET') && !e.message.includes('SECRET') && /百炼|Bailian/.test(e.message))
    setResponse({ login: { wait: 5000 } })
    await assert.rejects(loginBailianCli(locale, { ...options, timeoutMs: 100 }), { code: 'loginTimeout' })
  }
  setResponse({ login: { wait: 5000 } })
  const loginAbort = new AbortController(), loginPending = loginBailianCli('en', { ...options, signal: loginAbort.signal })
  loginAbort.abort()
  await assert.rejects(loginPending, { name: 'AbortError' })
  await assert.rejects(loginBailianCli('en', { env: { PATH: '.;' }, platform: 'win32' }), { code: 'missing' })

  // ── e2e:三态配置、调度、缓存、账本与 codec ──
  process.env.PATH = bin
  process.env.DSH_HOME = join(root, 'dsh')
  process.env.BAILIAN_CONFIG_DIR = env.BAILIAN_CONFIG_DIR
  const services = {}
  apply({ on: () => () => {}, inject() {}, get: () => undefined, logger: { info() {}, warn() {}, error() {} },
    effect: (fn, label) => { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup); if (label === 'cost-meter: quota query cancellation') cancelQueries = cleanup },
    provide: (name, service) => { services[name] = service },
  })
  const api = services.costMeter
  const codec = state => {
    const result = TYPERT.invocations.find(x => x.method === 'getState').result.schema.safeParse(JSON.parse(JSON.stringify(state)))
    assert.equal(result.success, true, result.success ? '' : JSON.stringify(result.error.issues))
  }
  const start = count()
  let state = await api.updateConfig({ locale: 'en', codingPlans: { qwen: { enabled: true, display: 'both' } } })
  assert.equal(state.codingPlans.qwen.quotaSource, 'local')
  assert.equal(count(), start, 'local mode never runs the CLI')

  setResponse({})
  await api.updateConfig({ codingPlans: { qwen: { quotaSource: 'bailian' } } })
  let result = await api.refreshCodingPlan('qwen')
  assert.equal(result.ok, true)
  state = result.state
  codec(state)
  assert.equal(state.codingPlans.qwen.quotaSource, 'bailian')
  assert.equal(state.codingPlans.qwen.windows.fiveHour.percent, 0)
  assert.equal(state.codingPlans.qwen.windows.source.text, 'Coding Plan (pro) (CLI)')
  const afterRefresh = count()
  assert.equal(afterRefresh, start + 2, 'e2e refresh runs both subcommands')
  await api.getState(); await api.getState()
  assert.equal(count(), afterRefresh, 'polls reuse the CLI result')
  assert.equal(state.planStats.providers.qwen, undefined, 'no local estimates from an unknown CLI billing period')

  setResponse({ token: { payload: {} }, coding: { payload: {} }, tokenRaw: { payload: { data: monthlyPayload } } })
  result = await api.refreshCodingPlan('qwen')
  assert.equal(result.ok, true, 'monthly-only Token Plan reaches the host quota card')
  assert.deepEqual(result.state.codingPlans.qwen.windows.monthly, personal.monthly)
  assert.equal(result.state.codingPlans.qwen.windows.fiveHour, undefined, 'old windows do not remain after switching to monthly quota')
  assert.equal(result.state.codingPlans.qwen.windows.source.text, 'Token Plan (CLI)')
  codec(result.state)
  const afterMonthlyRefresh = count()
  await api.getState()
  assert.equal(count(), afterMonthlyRefresh, 'monthly quota is cached like other windows')

  const readLedger = () => JSON.parse(readFileSync(join(process.env.DSH_HOME, 'storages', 'cost-meter', 'ledger.json'), 'utf8'))
  await until(() => existsSync(join(process.env.DSH_HOME, 'storages', 'cost-meter', 'ledger.json')) && readLedger().config.codingPlans.qwen.quotaSource === 'bailian')
  assert.equal(readLedger().config.codingPlans.qwen.quotaSource, 'bailian', 'disk persists the Bailian source')

  // 并发刷新合并为一次查询(两个子进程)。
  setResponse({ token: { wait: 200 }, coding: { wait: 200, payload: codingPayload } })
  const concurrentStart = count()
  await Promise.all([api.refreshCodingPlan('qwen'), api.refreshCodingPlan('qwen'), api.refreshCodingPlan('qwen')])
  assert.equal(count(), concurrentStart + 2, 'concurrent refreshes share one query pair')

  setResponse({ token: { wait: 200, payload: {} }, coding: { wait: 200, payload: {} }, tokenRaw: { payload: monthlyPayload } })
  const concurrentFallbackStart = count()
  const monthlyResults = await Promise.all([api.refreshCodingPlan('qwen'), api.refreshCodingPlan('qwen'), api.refreshCodingPlan('qwen')])
  assert.equal(count(), concurrentFallbackStart + 3, 'concurrent refreshes share one normal pair and one fallback')
  for (const item of monthlyResults) assert.deepEqual(item.state.codingPlans.qwen.windows.monthly, personal.monthly)

  // soft 失败:有登录态但无任何订阅 → off + 中性文案。
  setResponse({ token: { payload: {} }, coding: { payload: {} } })
  result = await api.refreshCodingPlan('qwen')
  assert.equal(result.ok, false)
  assert.equal(result.state.codingPlans.qwen.status, 'off', result.message)
  assert.match(result.message, /no recognized plan quota/)
  assert.deepEqual(result.state.codingPlans.qwen.windows, {})
  // 硬失败:双命令退出 → error + 登录提示,错误遵守查询间隔。
  setResponse({ token: { exit: 1, stderr: 'SECRET_CHILD_A' }, coding: { exit: 1, stderr: 'SECRET_CHILD_B' }, auth: { payload: openApiStatus } })
  result = await api.refreshCodingPlan('qwen')
  assert.equal(result.ok, false)
  assert.equal(result.state.codingPlans.qwen.status, 'error')
  assert.match(result.message, /bl usage token-plan/)
  assert.ok(!JSON.stringify(result).includes('SECRET'))
  const errorCount = count()
  await api.getState(); await api.getState()
  assert.equal(count(), errorCount, 'errors are cached instead of spawning every poll')

  assert.equal(result.state.codingPlans.qwen.loginRequired, undefined, 'network/query failure with OpenAPI credentials is not a login prompt')
  setResponse({ token: { exit: 3 }, coding: { exit: 3 } })
  result = await api.refreshCodingPlan('qwen')
  assert.equal(result.state.codingPlans.qwen.loginRequired, true, 'explicit CLI AUTH exit can require login even when a credential is stored')
  setResponse({ token: { exit: 1 }, coding: { exit: 1 }, auth: { payload: { authenticated: false } } })
  result = await api.refreshCodingPlan('qwen')
  assert.equal(result.state.codingPlans.qwen.loginRequired, true)
  codec(result.state)
  setResponse({ token: { exit: 1 }, coding: { exit: 1 }, auth: { raw: 'SECRET_BAD_STATUS' } })
  result = await api.refreshCodingPlan('qwen')
  assert.equal(result.state.codingPlans.qwen.loginRequired, undefined, 'unknown status remains a query failure')

  setResponse({ login: { wait: 500 }, afterLogin: DEFAULT().auth.payload })
  const concurrentLoginStart = count()
  const logins = [api.loginCodingPlan('qwen'), api.loginCodingPlan('qwen'), api.loginCodingPlan('qwen')]
  await until(() => readCalls().slice(concurrentLoginStart).some(args => args.join('|') === loginArgs.join('|')))
  const whileLogin = count()
  await api.getState(); await api.getState()
  assert.equal(count(), whileLogin, 'polling does not query quota during login')
  const loginResults = await Promise.all(logins)
  for (const completed of loginResults) {
    assert.equal(completed.ok, true)
    assert.equal(completed.state.codingPlans.qwen.status, 'ok')
    assert.equal(completed.state.codingPlans.qwen.loginRequired, undefined)
    assert.match(completed.message, /login completed/)
    codec(completed.state)
  }
  assert.equal(count(), concurrentLoginStart + 4, 'concurrent login shares one login, status check and quota pair')
  setResponse({ token: { exit: 3 }, coding: { exit: 3 } })
  result = await api.loginCodingPlan('qwen')
  assert.equal(result.ok, false, 'a saved console entry cannot override a rejected session')
  assert.equal(result.state.codingPlans.qwen.loginRequired, true)
  assert.doesNotMatch(result.message, /login completed/)
  setResponse({ login: { exit: 1, stderr: 'SECRET_SERVICE_LOGIN' } })
  result = await api.loginCodingPlan('qwen')
  assert.equal(result.ok, false)
  assert.ok(!JSON.stringify(result).includes('SECRET'))
  assert.match(result.message, /Bailian CLI login failed/)
  assert.notEqual((await api.loginCodingPlan('minimax')).message, 'codingPlanLoginNotSupported')

  setResponse({ token: { payload: {} }, coding: { payload: {} } })
  result = await api.loginCodingPlan('qwen')
  assert.equal(result.ok, true, 'auth success does not promise a subscription')
  assert.equal(result.state.codingPlans.qwen.status, 'off')
  assert.match(result.message, /login completed, but quota query failed/)

  setResponse({ login: { wait: 5000 } })
  const switchedLoginStart = count(), switchedLogin = api.loginCodingPlan('qwen')
  await until(() => count() > switchedLoginStart)
  await api.updateConfig({ codingPlans: { qwen: { quotaSource: 'local' } } })
  result = await switchedLogin
  assert.equal(result.ok, false)
  assert.match(result.message, /cancelled/)
  assert.equal(result.state.codingPlans.qwen.quotaSource, 'local')
  setResponse({})
  await api.updateConfig({ codingPlans: { qwen: { quotaSource: 'bailian' } } })

  // 竞态:晚到的 Bailian 结果不能覆盖已切回的本地估算。
  setResponse({ token: { wait: 1500 }, coding: { wait: 1500 } })
  const beforeRace = count()
  const inFlight = api.refreshCodingPlan('qwen')
  await until(() => count() > beforeRace)
  state = await api.updateConfig({ codingPlans: { qwen: { quotaSource: 'local' } } })
  await inFlight
  state = await api.getState()
  assert.match(state.codingPlans.qwen.windows.credits.text, /est/)
  assert.equal(state.codingPlans.qwen.windows.fiveHour, undefined, 'late Bailian result cannot overwrite local mode')

  // 关闭与隐藏:不再启动子进程。
  setResponse({})
  await api.updateConfig({ codingPlans: { qwen: { quotaSource: 'bailian', enabled: false } } })
  const disabledCount = count()
  await api.getState(); await api.refreshCodingPlan('qwen')
  assert.equal(count(), disabledCount)
  assert.equal((await api.loginCodingPlan('qwen')).ok, false)
  assert.equal(count(), disabledCount, 'disabled login never executes a child')
  await api.updateConfig({ codingPlans: { qwen: { enabled: true, display: 'off' } } })
  await api.getState()
  assert.equal(count(), disabledCount, 'hidden source never executes the CLI')
  assert.equal((await api.loginCodingPlan('qwen')).ok, false)
  assert.equal(count(), disabledCount, 'hidden login never executes a child')

  // 重启读回:磁盘三态配置经 store 加载路径保留(此时 display=off,不触发查询)。
  // 账本 flush 有防抖:先等 off 真正落盘,再起第二个实例,否则旧快照会重新触发查询。
  await until(() => existsSync(join(process.env.DSH_HOME, 'storages', 'cost-meter', 'ledger.json')) && readLedger().config.codingPlans.qwen.display === 'off')
  const services2 = {}
  apply({ on: () => () => {}, inject() {}, get: () => undefined, logger: { info() {}, warn() {}, error() {} },
    effect: fn => { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup) },
    provide: (name, service) => { services2[name] = service },
  })
  const reloaded = await services2.costMeter.getState()
  assert.equal(reloaded.codingPlans.qwen.quotaSource, 'bailian', 'disk reload keeps the Bailian source')
  codec(reloaded)
  assert.equal(count(), disabledCount, 'reload with display=off spawns nothing')

  // 设置客户端哨兵:第三选项与双语 note 已进入打包产物。
  const clientSrc = readFileSync(new URL('../lib/client.ui.js', import.meta.url), 'utf8') + readFileSync(new URL('../lib/client.plan-accounts.js', import.meta.url), 'utf8')
  assert.ok(clientSrc.includes('value:"bailian"'), '额度来源下拉含百炼第三项')
  assert.ok(clientSrc.includes('qwenBailianNote') && clientSrc.includes('qwenSourceBailian'), '百炼双语文案存在')

  setResponse({ login: { wait: 5000 } })
  await api.updateConfig({ codingPlans: { qwen: { display: 'both' } } })
  const unloadStart = count(), unloadLogin = api.loginCodingPlan('qwen')
  await until(() => count() > unloadStart)
  cancelQueries()
  result = await unloadLogin
  assert.equal(result.ok, false)
  assert.match(result.message, /cancelled/)
  assert.equal(result.state, undefined, 'unloaded service cannot rebuild state')
} finally {
  for (const cleanup of cleanups.reverse()) await cleanup()
  for (const [name, value] of Object.entries(savedEnv)) { if (value === undefined) delete process.env[name]; else process.env[name] = value }
  assert.equal(dirname(resolve(root)), resolve(tmpdir()))
  rmSync(root, { recursive: true, force: true })
}
console.log('[ok] 百炼 CLI 三档额度来源:解析/合并、真实子进程、脱敏、超时、缓存、并发、切源、账本与 codec 回归通过')

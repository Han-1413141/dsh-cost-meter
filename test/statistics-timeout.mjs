import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const timers = new Set(), idle = new Set()
const clock = {
  setTimeout: (fn, ms) => {
    if (ms === 60000) { const id = { unref() {}, fire() { idle.delete(id); fn() } }; idle.add(id); return id }
    const id = setTimeout(() => { timers.delete(id); fn() }, ms === 15000 ? 5 : ms); timers.add(id); return id
  },
  clearTimeout: id => { clearTimeout(id); timers.delete(id); idle.delete(id) },
}
let factory
vm.runInNewContext(readFileSync(new URL('../src/statistics/index.js', import.meta.url), 'utf8').replace('return { mount, prefetchStatistics', 'return { readRequest, requestWithDeadline, mount, prefetchStatistics'), {
  ...clock, window: { __ModuleLoader__: { load: module => { factory = module.factory } } },
})
const ui = factory(() => ({}))
let resolveLate, calls = 0
const api = { timeoutMessage: () => '读取费用记录超时，请刷新重试。', getSessionBilling: () => ++calls === 1 ? new Promise(resolve => { resolveLate = resolve }) : Promise.resolve({ totalCalls: 42 }) }
const query = { sessionId: 'fixture' }
const first = ui.readRequest(api, 'getSessionBilling', query, 'r1')
assert.equal(ui.readRequest(api, 'getSessionBilling', query, 'r1'), first, 'pending reads are shared')
await assert.rejects(first, /读取费用记录超时/)
assert.equal((await ui.readRequest(api, 'getSessionBilling', query, 'r1')).totalCalls, 42, 'retry replaces timed-out request')
resolveLate({ totalCalls: 1 }); await Promise.resolve()
assert.equal((await ui.readRequest(api, 'getSessionBilling', query, 'r1')).totalCalls, 42, 'late result cannot overwrite retry')
assert.equal(calls, 2)
assert.equal(idle.size, 1, 'each browser cache owns only one idle timer')
for (const timer of idle) timer.fire()
await ui.readRequest(api, 'getSessionBilling', query, 'r1')
assert.equal(calls, 3, 'an idle cache releases its response and the next open reads again')
for (const timer of idle) timer.fire()

let completeMount, unmounts = 0
await assert.rejects(ui.mount({ get: () => ({ $mount: () => new Promise(resolve => { completeMount = resolve }) }) }, () => 'en'), /timed out/)
completeMount(() => { unmounts++ }); await Promise.resolve(); await Promise.resolve()
assert.equal(unmounts, 1, 'late contribution mount is cleaned up')

const main = readFileSync(new URL('../src/client/03-settings-panels-main.js', import.meta.url), 'utf8')
const start = main.indexOf('    function loadWithDeadline('), end = main.indexOf('\n    }', start) + 6
const context = vm.createContext(clock)
vm.runInContext(main.slice(start, end), context)
await assert.rejects(context.loadWithDeadline(() => new Promise(() => {}), 'retry page'), /retry page/)
assert.equal(await context.loadWithDeadline(() => Promise.resolve('page'), 'retry page'), 'page')
const mountStart = main.indexOf('    async function mountWithDeadline(')
vm.runInContext(main.slice(mountStart, main.indexOf('\n    }', mountStart) + 6), context)
let late, closed = 0
const ctx = { get: () => ({ $mount: () => new Promise(resolve => { late = resolve }) }) }
await assert.rejects(context.mountWithDeadline(ctx, {}, 'retry RPC'), /retry RPC/)
const detach = await context.mountWithDeadline({ get: () => ({ $mount: () => () => { closed++ } }) }, {}, 'retry RPC')
late(() => { closed++ })
await new Promise(resolve => setImmediate(resolve))
assert.equal(closed, 1, 'release only the timed-out registration')
detach()
assert.equal(closed, 2)
assert.equal(timers.size, 0, 'settled operations leave no deadline timers')
console.log('[ok] Statistics loading: deadlines, retry, cache deduplication, stale-response isolation and late mount cleanup')

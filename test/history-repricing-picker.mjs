// Client UI regression for the historical repricing picker: sidebar labels, raw keys,
// zero-amount models, skipped-record models, and the auxiliary-usage detail display.
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'

const KEY = 'fixture-codex:timeline-3'
const SIDEBAR = 'Fixture subscription:Timeline-3'
const SIBLING = 'fixture-api:timeline-3'
const OTHER = 'fixture-codex:timeline-2'
const OLDER = 'fixture-codex:timeline-1'
const TOTAL_ONLY = 'deepseek-official:deepseek-v4-pro'
const SKIPPED_ONLY = 'fixture-api:retired-model'

let active, factory
const react = {
  Component: class {},
  useMemo: fn => fn(),
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
  Fragment: 'fragment',
  useState: initial => {
    const runner = active, i = runner.cursor++
    if (!(i in runner.slots)) runner.slots[i] = typeof initial === 'function' ? initial() : initial
    return [runner.slots[i], next => {
      const value = typeof next === 'function' ? next(runner.slots[i]) : next
      if (!Object.is(value, runner.slots[i])) { runner.slots[i] = value; runner.dirty = true }
    }]
  },
  useRef: value => { const i = active.cursor++; return active.slots[i] ??= { current: value } },
  useId: () => { const i = active.cursor++; return active.slots[i] ??= 'test-id-' + i },
  useLayoutEffect: (effect, deps) => react.useEffect(effect, deps),
  useEffect: (effect, deps) => {
    const runner = active, i = runner.cursor++, previous = runner.slots[i]
    if (!previous || !deps || deps.some((value, index) => !Object.is(value, previous.deps?.[index]))) {
      previous?.cleanup?.()
      const entry = runner.slots[i] = { deps }
      runner.effects.push(() => { entry.cleanup = effect() })
    }
  },
}

vm.runInNewContext(readFileSync(new URL('../src/pricing/index.js', import.meta.url), 'utf8')
  .replace('return { mount, CONTRIBUTION }', 'return { History, SearchPriceSelect }'), {
  window: { __ModuleLoader__: { load: value => { factory = value.factory } } },
  navigator: { language: 'zh' },
  setTimeout, clearTimeout,
})
const pricing = factory(name => name === 'react' ? react : {})

function renderer(component, props) {
  const runner = { slots: [], cursor: 0, effects: [], dirty: false }
  return () => {
    let tree
    for (let round = 0; round < 30; round++) {
      active = runner; runner.cursor = 0; runner.effects = []; runner.dirty = false
      tree = component(props())
      for (const effect of runner.effects) effect()
      if (!runner.dirty) return tree
    }
    throw new Error('component state did not settle')
  }
}
const nodes = tree => tree && typeof tree === 'object' ? [tree, ...(tree.children ?? []).flatMap(nodes)] : []
const textOf = tree => typeof tree === 'string' ? tree : (tree?.children ?? []).map(textOf).join('')
const button = (tree, label) => nodes(tree).find(node => node.type === 'button' && textOf(node) === label)
const combo = tree => nodes(tree).find(node => node.type === 'input' && node.props.role === 'combobox')
const optionNodes = tree => nodes(tree).find(node => node.props.role === 'listbox') ? nodes(tree).filter(node => node.props.role === 'option') : []

const zeroBucket = calls => ({ input: 100000, cacheRead: 1900000, output: 12000, cacheWrite: 0, reasoning: 0, calls, cost: 0, apiCost: 0 })
const state = {
  config: {},
  today: { date: '2026-12-16', byProviderModel: {
    [KEY]: zeroBucket(44),
    [SIBLING]: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 2, cost: 2.5, apiCost: 2.5 },
    [OTHER]: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 1.5, apiCost: 1.5 },
    [OLDER]: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 1.0, apiCost: 1.0 },
  } },
  month: { date: '2026-12', byProviderModel: { [KEY]: zeroBucket(44) } },
  total: { date: 'total', byProviderModel: { [KEY]: zeroBucket(44), [TOTAL_ONLY]: { input: 1, output: 1, calls: 1, cost: 0.1, apiCost: 0.1 } } },
  history: [{ date: '2026-12-16', byProviderModel: { [KEY]: zeroBucket(44) } }],
  modelLabels: {
    [KEY]: SIDEBAR,
    [SIBLING]: 'Fixture API:Timeline-3',
    [OTHER]: 'Fixture subscription:Timeline-2',
    [OLDER]: 'Fixture subscription:Timeline-1',
    [TOTAL_ONLY]: 'DeepSeek:DeepSeek-V4-Pro',
  },
}
const runAt = Date.parse('2026-12-16T06:30:00Z')
const runs = [{
  at: runAt, before: 0, after: 0, days: 0, sessions: 0, skipped: 2, model: KEY,
  skippedDetails: [
    { sessionId: 'session-timeline-fixture', date: '2026-12-16', model: KEY, reason: 'auxiliaryUsage', fields: [
      { field: 'input', ledger: 100000, log: 90292 },
      { field: 'cacheRead', ledger: 1900000, log: 1876979 },
      { field: 'output', ledger: 12000, log: 11704 },
      { field: 'calls', ledger: 44, log: 36 },
    ] },
    { sessionId: 'session-timeline-older', date: '2026-11-02', model: SKIPPED_ONLY, reason: 'usage', fields: [
      { field: 'output', ledger: 9, log: 7 },
    ] },
  ],
}]
const retained = new Set([KEY, SIBLING, OTHER, OLDER, TOTAL_ONLY])
const rpcCalls = []
let reprices = []
const rpc = async (method, ...args) => {
  rpcCalls.push([method, ...args])
  if (method === 'getRepricingHistory') return structuredClone(runs)
  if (method === 'repriceModelHistory') {
    reprices.push(args[1])
    if (!retained.has(args[1])) throw new Error('此渠道模型没有保留的历史记录')
    return { ok: true, message: '已重算 1 条会话日期记录，0 条保留原金额。' }
  }
  throw new Error('unexpected RPC: ' + method)
}
const historyProps = () => ({
  state, locale: 'zh', api: { reload: async () => {} }, rpc, disabled: false,
  formatMoneyUsd: usd => '$' + (Number(usd) || 0).toFixed(2),
})
const history = renderer(pricing.History, historyProps)
let tree = history()
const selectProps = current => nodes(current).find(node => node.type?.name === 'SearchPriceSelect').props
const initialValues = Array.from(selectProps(tree).options, option => option.value)
assert.deepEqual(initialValues, ['', TOTAL_ONLY, SIBLING, OLDER, OTHER, KEY],
  'zero-amount byProviderModel key, total-only and all sibling models are listed before history loads')
assert.ok(!initialValues.includes(SKIPPED_ONLY), 'skipped-only model is not invented from current state')

await new Promise(resolve => setImmediate(resolve))
tree = history()
const afterRuns = selectProps(tree).options
const values = Array.from(afterRuns, option => option.value)
assert.equal(values.length, new Set(values).size, 'options dedupe by raw key (including a key in both state and skipped records)')
assert.deepEqual(values, ['', TOTAL_ONLY, SKIPPED_ONLY, SIBLING, OLDER, OTHER, KEY], 'all models remain and skipped-record-only models join the list')
assert.equal(values.filter(value => value === KEY).length, 1, 'the skipped KEY is not duplicated after history loads')
const optionOf = key => afterRuns.find(option => option.value === key)
assert.equal(optionOf(KEY).label, SIDEBAR + ' · ' + KEY, 'selected value stays the raw key and the label exposes the sidebar name plus raw key')
assert.equal(optionOf(SIBLING).label, 'Fixture API:Timeline-3 · ' + SIBLING, 'same model on another channel stays a distinct, unambiguous option')
assert.equal(optionOf(SKIPPED_ONLY).label, SKIPPED_ONLY, 'no fabricated sidebar label for skipped-only models')

function search(query, initialValue = '') {
  let value = initialValue
  const writes = []
  const render = renderer(pricing.SearchPriceSelect, () => ({
    options: afterRuns, value, label: '选择渠道与模型', placeholder: '搜索历史渠道或模型', locale: 'zh',
    onChange: next => { writes.push(next); value = next },
  }))
  let current = render()
  combo(current).props.onFocus(); current = render()
  combo(current).props.onChange({ target: { value: query } }); current = render()
  return {
    get tree() { return current },
    get value() { return value },
    writes, render, refresh: () => { current = render(); return current },
    matchedValues: () => optionNodes(current).map(node => node.props.key).filter(key => key !== ''),
    matchedLabels: () => optionNodes(current).map(textOf).filter(label => label !== '全部模型'),
    pick: key => {
      const option = optionNodes(current).find(node => node.props.key === key)
      assert.ok(option, 'option is visible: ' + key)
      option.props.onClick(); current = render()
    },
  }
}

{
  const result = search(SIDEBAR)
  assert.deepEqual(result.matchedValues(), [KEY], 'search by the full sidebar name finds the target and only it')
  assert.ok(result.matchedLabels().every(label => label.includes(SIDEBAR) && label.includes(KEY)))
}
{
  const result = search('Fixture subscription')
  assert.deepEqual(result.matchedValues(), [OLDER, OTHER, KEY], 'search by the sidebar provider prefix finds every model on that channel')
}
{
  const result = search(KEY)
  assert.deepEqual(result.matchedValues(), [KEY], 'search by the raw key finds the exact channel/model')
}
{
  const result = search('timeline-3')
  assert.deepEqual(result.matchedValues(), [SIBLING, KEY], 'searching timeline-3 finds both channels for that model, not its older siblings')
}
{
  const result = search('Fixture subscription:Timeline-3')
  assert.deepEqual(result.writes, [], 'typing a query submits nothing')
  result.pick(KEY)
  assert.deepEqual(result.writes, [KEY], 'choosing the target submits the raw key, never the sidebar label')
  assert.equal(combo(result.tree).props.value, SIDEBAR + ' · ' + KEY, 'closed field shows the chosen option label')
}

// Selecting a model through History keeps the raw key in the RPC payload.
{
  const change = selectProps(tree).onChange
  change(KEY); tree = history()
  button(tree, '重算此模型的历史费用').props.onClick(); tree = history()
  assert.ok(textOf(tree).includes('将修改历史费用'), 'confirmation is required and names the chosen raw key')
  assert.ok(textOf(tree).includes(KEY))
  await button(tree, '确认重算').props.onClick()
  tree = history()
  assert.ok(rpcCalls.some(call => call[0] === 'repriceModelHistory' && call[1] === true && call[2] === KEY), 'the raw key is sent to repriceModelHistory')
  assert.ok(textOf(tree).includes('已重算 1 条会话日期记录'), 'successful reprice message is shown')
}
// A model retained only in an old skippedDetails entry stays selectable, but an actual
// stale reprice request fails visibly instead of being presented as a success.
{
  const change = selectProps(tree).onChange
  change(SKIPPED_ONLY); tree = history()
  button(tree, '重算此模型的历史费用').props.onClick(); tree = history()
  await button(tree, '确认重算').props.onClick()
  tree = history()
  assert.ok(rpcCalls.some(call => call[0] === 'repriceModelHistory' && call[2] === SKIPPED_ONLY), 'skipped-only option still submits its raw key')
  assert.match(textOf(tree), /此渠道模型没有保留的历史记录/, 'stale skipped-only model reports the host error')
  assert.ok(!textOf(tree).includes('已重算 1 条会话日期记录'), 'stale model is not presented as a successful reprice')
}
// The auxiliary-usage detail currently shows the reason and raw ledger-minus-log fields.
{
  const detail = nodes(tree).find(node => node.props.className === 'cm-repricing-skipped')
  assert.ok(detail, 'skipped detail is rendered from the run record')
  const text = textOf(detail)
  assert.ok(text.includes('2 条未重算'))
  assert.ok(text.includes('标题或重试请求缺少逐次用量，无法确定费用'), 'current auxiliary-usage wording is shown')
  assert.ok(text.includes('calls: 账本 44 − 日志 36 = 8'), 'calls difference is shown as ledger minus log')
  assert.ok(text.includes('input: 账本 100000 − 日志 90292 = 9708'), 'token difference is shown as ledger minus log')
  assert.ok(text.includes('session-timeline-fixture · 2026-12-16 · ' + KEY), 'the skipped session/date/model is shown')
}
console.log('[ok] history repricing picker: sidebar name/raw key/timeline-3 search, zero-amount model, skipped-only model dedupe, raw-key submission, stale failure, auxiliary detail')

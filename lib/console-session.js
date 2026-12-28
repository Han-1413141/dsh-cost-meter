import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, lstatSync, unlinkSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'

// Only the basename of a private, generated profile is stored here. It must
// never be a user-supplied path, another desktop profile or a symlink.
function profiles(base, scope, site) {
  const group = !scope || scope === 'web' ? 'web' : scope === 'desktop' ? 'desktop'
    : createHash('sha256').update(String(scope)).digest('hex').slice(0, 20)
  const prefix = site + '-' + group + '-'
  const marker = '.cost-meter-' + site
  const link = join(base, prefix + 'profile')
  function valid(path) {
    if (!path || dirname(path) !== base || !basename(path).startsWith(prefix)
      || !/^[a-zA-Z0-9]{6}$/.test(basename(path).slice(prefix.length))) return false
    return true
  }
  function owned(path) {
    return valid(path) && lstatSync(path, { throwIfNoEntry: false })?.isDirectory()
      && lstatSync(join(path, marker), { throwIfNoEntry: false })?.isFile()
  }
  return {
    read(repair = false) {
      const entry = lstatSync(link, { throwIfNoEntry: false })
      if (!entry?.isFile() || entry.size > 80) return null
      const name = readFileSync(link, 'utf8')
      if (basename(name) !== name) return null
      const path = join(base, name)
      if (owned(path)) return path
      // A profile can be manually removed. Only repair a dangling pointer
      // in our own namespace on an explicit sign-in or disconnect.
      if (repair && valid(path) && !lstatSync(path, { throwIfNoEntry: false })) unlinkSync(link)
      return null
    },
    make() {
      mkdirSync(base, { recursive: true, mode: 0o700 })
      const path = mkdtempSync(join(base, prefix))
      writeFileSync(join(path, marker), '1', { flag: 'wx', mode: 0o600 })
      return path
    },
    select(path) {
      if (!owned(path)) throw new Error('Unknown browser profile')
      writeFileSync(link, basename(path), { flag: 'wx', mode: 0o600 })
    },
    async remove(path) {
      if (owned(path)) await rm(path, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 })
      const entry = lstatSync(link, { throwIfNoEntry: false })
      if (entry?.isFile() && entry.size <= 80 && readFileSync(link, 'utf8') === basename(path)) unlinkSync(link)
    },
  }
}

export function createConsoleSession(base, scope, site, read) {
  if (site !== 'scnet' && site !== 'deepseek') throw new Error('Unknown console site')
  const storage = profiles(resolve(base), scope, site)
  let profile = null, job, value, clearing, cleanup, lastFinishedAt = 0
  function sync(repair = false) {
    if (clearing) return
    // Another process using this same DSH profile may have disconnected.
    let current
    try { current = storage.read(repair) } catch { current = null }
    if (profile !== current) {
      profile = current
      value = undefined
      job?.controller.abort()
    }
  }
  function state() {
    if (clearing) return 'refreshing'
    sync()
    if (job) return job.interactive ? 'pending' : 'refreshing'
    if (cleanup) return 'failed'
    if (value?.error === 'login') return 'expired'
    if (value?.error) return 'failed'
    return profile ? 'connected' : 'idle'
  }
  function start(interactive) {
    if (clearing || cleanup) return
    if (job) return job.promise
    const task = { interactive, controller: new AbortController() }
    job = task
    // Cancelling a re-login must not turn an expired session back into a live one.
    if (interactive && (site === 'scnet' || !profile)) value = undefined
    const timer = setTimeout(() => {
      task.timeout = true
      task.controller.abort()
    }, interactive ? 300_000 : 22_000)
    timer.unref?.()
    task.promise = (async () => {
      let fresh
      try {
        if (!profile && interactive) fresh = storage.make()
        const result = await read(fresh ?? profile, interactive, task.controller.signal)
        sync()
        if (task.controller.signal.aborted) return
        if (site === 'deepseek' && !result.error &&
          (!Number.isFinite(result.fetchedAt) || !Number.isFinite(result.validUntil))) {
          value = { error: 'unavailable' }
          return
        }
        if (fresh && !result.error) {
          storage.select(fresh)
          profile = fresh
          fresh = null
        }
        value = result
      } catch {
        if (!task.controller.signal.aborted) value = { error: 'unavailable' }
      } finally {
        clearTimeout(timer)
        if (task.timeout && !clearing) value = { error: interactive ? 'timeout' : 'unavailable' }
        if (fresh) {
          try { await storage.remove(fresh) } catch { cleanup = fresh }
        }
        lastFinishedAt = Date.now()
        job = null
      }
    })()
    return task.promise
  }
  async function stop() {
    // Keep the slot reserved until the browser and its files are closed.
    const old = job
    old?.controller.abort()
    await old?.promise
  }
  async function disconnect() {
    const old = profile
    profile = null
    value = undefined
    await stop()
    for (const path of [cleanup, old]) {
      if (!path) continue
      try {
        await storage.remove(path)
        cleanup = null
      } catch {
        cleanup = path
        break
      }
    }
  }
  function expired() {
    return [value?.resetAt, value?.validUntil].some(at => Number.isFinite(at) && at <= Date.now())
  }
  function canRefresh() {
    return profile && !job?.interactive && value?.error !== 'login'
  }
  return {
    state, stop,
    isBusy: () => Boolean(job || clearing),
    async action(action) {
      if (clearing) return clearing
      sync(action === 'disconnect' || action === 'login')
      if (action === 'login') {
        if (!job && state() !== 'connected') void start(true)
      } else if (action === 'refresh' && site === 'deepseek') {
        if (canRefresh()) void start(false)
      } else if (action === 'cancel') {
        if (job?.interactive) await stop()
      } else if (action === 'disconnect') {
        clearing = disconnect().finally(() => { clearing = null })
        await clearing
      }
    },
    peek() {
      sync()
      if (cleanup) return { error: 'cleanup' }
      if (clearing || expired()) return null
      return value ?? null
    },
    async read(plan, { force, localOnly }) {
      sync()
      if (localOnly || !canRefresh()) return
      const minutes = Math.max(1, Math.min(1440, Number(plan.refreshMinutes) || 15))
      const now = Date.now()
      const retryAt = lastFinishedAt + (site === 'deepseek' ? minutes : 1) * 60_000
      if (force) await start(false)
      else if (!job && (value?.error ? now >= retryAt : !value || now - value.fetchedAt >= minutes * 60_000 || expired())) {
        // A background browser read must not stall the rest of the cost panel.
        void start(false)
      }
    },
  }
}

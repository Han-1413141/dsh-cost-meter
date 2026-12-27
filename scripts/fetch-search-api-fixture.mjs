// Fetch public upstream sources at an immutable commit; never a mutable branch.
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
export const commit = '687f282e8625c6b8d11ff58211a90524be2e4317'
const destination = resolve(process.argv[2] ?? '.tmp-search-api-source')

// A transient error from the CDN must not change the tested revision.
async function fetchSource(file) {
  const url = `https://raw.githubusercontent.com/deepseek-ai/deepseek-harness/${commit}/packages/web/web-deepseek-api/src/${file}`
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) })
    if (response.ok) return response.text()
    await response.body?.cancel()
    if (attempt >= 2 || ![502, 503, 504].includes(response.status)) {
      throw new Error(`Upstream ${file}: HTTP ${response.status}`)
    }
    await delay(1000 * (attempt + 1))
  }
}

await mkdir(destination, { recursive: true })
for (const file of ['search.ts', 'fetch.ts', 'transport.ts']) {
  const source = await fetchSource(file)
  if (source.length > 100000) throw new Error('Unexpected upstream source size')
  await writeFile(resolve(destination, file), source, 'utf8')
}
console.log(`Pinned DeepSeek Search/Fetch source ${commit} -> ${destination}`)

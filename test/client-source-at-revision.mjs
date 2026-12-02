import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// Historical comparisons must enumerate the files shipped by that revision.
export function readClientSource(root, revision) {
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 })
  const dir = join(root, 'src/client')
  const tree = revision && revision + ':src/client'
  const names = tree ? git(['ls-tree', '-z', '--name-only', tree]).split('\0') : readdirSync(dir)
  return names.filter(name => name.endsWith('.js')).sort().map(name =>
    tree ? git(['show', tree + '/' + name]) : readFileSync(join(dir, name), 'utf8')).join('')
}

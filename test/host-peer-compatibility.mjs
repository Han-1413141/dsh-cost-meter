// #195: exercise the real DSH admission check and startup bundle selection.
// DSH 0.2.1-rc.2 decides on engines.dsh and ignores
// peerDependencies whenever it is present (dsh-app-boot unmetRequirements), so both
// admission paths and the handover between them are covered here.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

assert.ok(process.env.DSH_TEST_NODE_MODULES, 'set DSH_TEST_NODE_MODULES to the pinned next host dependencies')
const req = createRequire(join(resolve(process.env.DSH_TEST_NODE_MODULES), '__peer_test.cjs'))
const { evaluatePluginCompatibility, getDshRuntimeVersion, loadProfileDirectory } = await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-app-boot')).href)
const hostVersion = process.env.DSH_TEST_HOST_VERSION ?? JSON.parse(readFileSync(new URL('fixtures/next-host/package.json', import.meta.url), 'utf8')).dependencies['@deepseek-ai/dsh']
assert.equal(getDshRuntimeVersion(), hostVersion, 'run against the pinned host version')
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const peerNames = ['@deepseek-ai/dsh-credentials', '@deepseek-ai/dsh-home-paths']
const semver = req('semver')

// A tested-build list is separate from admission, including on older hosts.
const alpha = '0.3.0-alpha.1'
const rc = '0.3.0-rc.1'
const rc2 = '0.3.0-rc.2'
const rc3 = '0.3.0-rc.3'
const rc4 = '0.3.0-rc.4'
const rc5 = '0.3.0-rc.5'
const alpha04 = '0.4.0-alpha.1'
const alpha04_2 = '0.4.0-alpha.2'
const rc04 = '0.4.0-rc.1'
const rc04_2 = '0.4.0-rc.2'
const alpha041 = '0.4.1-alpha.1'
const alpha041_2 = '0.4.1-alpha.2'
const admitted = [
  '0.2.0-rc.1', '0.2.0-rc.2', '0.2.0', '0.2.1-alpha.1', '0.2.1-alpha.5', '0.2.1-rc.1', '0.2.1-rc.2',
  '0.2.1', '0.2.2-alpha.3', '0.2.2-rc.1', '0.2.2', '0.2.3-alpha.1', '0.2.3-alpha.2', '0.2.3-alpha.3',
  '0.2.3-alpha.4', alpha, rc, rc2, rc3, rc4, rc5, '0.3.0', '0.3.1', alpha04, alpha04_2, '0.4.0-alpha.3', rc04, rc04_2, alpha041, alpha041_2, hostVersion,
  '0.4.0', '1.0.0', '2.3.4',
]
const futurePrereleases = ['0.3.1-rc.1', '0.4.0-rc.3', '0.4.1-alpha.3', '0.4.2-rc.1', '1.0.0-beta.2', '2.3.4-rc.5']
const hostAdmitted = [
  ...admitted, ...futurePrereleases,
  '0.0.0', '0.1.0', '0.1.0-rc.5', '0.1.5-alpha.1', '0.1.7-rc.2', '0.2.0-alpha.1', '0.2.0-rc.0',
]
for (const version of [alpha, rc, rc2, rc3, rc4, rc5, alpha04_2, rc04, rc04_2, alpha041, alpha041_2]) {
  assert.equal(pkg.dsh.compatibility.dshReleases[version], 'compatible', version)
}
const rc1Gate = { ...pkg, engines: { dsh: '>=0.2.0-rc.1 <0.3.0-0 || 0.3.0-alpha.1 || 0.3.0-rc.1' } }
assert.equal(evaluatePluginCompatibility(rc1Gate, {}, rc2).exempted, false, 'v1.9.113 rejects DSH 0.3.0-rc.2 without an exemption')
const alphaOnly = { ...pkg, engines: { dsh: '>=0.2.0-rc.1 <0.3.0-0 || 0.3.0-alpha.1' } }
assert.equal(evaluatePluginCompatibility(alphaOnly, {}, rc).exempted, false, '#672: the v1.9.110 gate rejects the RC')
assert.equal(evaluatePluginCompatibility(alphaOnly, {}, rc2).exempted, false, '#686: v1.9.110 rejects DSH 0.3.0-rc.2 without an exemption')
const oldGate = { ...pkg, engines: { dsh: '>=0.2.0-rc.1 <0.3.0-0' } }
assert.equal(evaluatePluginCompatibility(oldGate, {}, alpha).exempted, false)
for (const version of hostAdmitted) assert.equal(evaluatePluginCompatibility(pkg, {}, version), undefined, `declared requirements admit ${version}`)

// 0.2.1 renamed the refusal field from `peers` to `requirements`; keep the lookup in one place.
const refused = result => Object.keys(result.requirements ?? result.peers)

// Both stores and DSH must accept all hosts without a per-release allow list.
assert.equal(pkg.engines?.dsh, '*')
for (const [label, range] of [['dsh.compatibility.dsh', pkg.dsh.compatibility.dsh], ['dshhub.compatibility.dsh', pkg.dshhub.compatibility.dsh]]) {
  assert.equal(range, pkg.engines.dsh, `${label} matches engines.dsh`)
}

// engines.dsh decides alone: a rejecting peer pair cannot change the verdict while it is present.
const { engines, ...withoutEngines } = pkg
const belowFloorPeers = Object.fromEntries(peerNames.map(name => [name, '>=0.0.1-0 <0.2.0-0']))
for (const [label, manifest] of [
  ['engines.dsh only, no peers', { name: pkg.name, version: pkg.version, engines }],
  ['engines.dsh with rejecting peers', { ...pkg, peerDependencies: belowFloorPeers }],
]) {
  assert.equal(evaluatePluginCompatibility(manifest, {}, hostVersion), undefined, `${label}: engines.dsh admits the running host`)
  for (const version of hostAdmitted) assert.equal(evaluatePluginCompatibility(manifest, {}, version), undefined)
}

// Verify the error field against the old restrictive manifest.
assert.deepEqual(refused(evaluatePluginCompatibility(rc1Gate, {}, rc2)), ['engines.dsh'])

// Without engines.dsh admission falls back to the peers, so that path stays covered too.
const previous = { ...withoutEngines, peerDependencies: belowFloorPeers }
const originalFailure = evaluatePluginCompatibility(previous)
assert.deepEqual(refused(originalFailure).sort(), [...peerNames].sort())
assert.equal(originalFailure.exempted, false, 'the pre-0.2 floor reproduces rejection without exemptions')
const peerOnly = { ...withoutEngines, peerDependencies: pkg.peerDependencies }
// Earlier hosts decide by the peers alone. Keep both admission paths in sync.
for (const version of hostAdmitted) {
  assert.equal(evaluatePluginCompatibility(peerOnly, {}, version), undefined, 'peer-only DSH accepts ' + version)
  assert.ok(semver.satisfies(version, pkg.engines.dsh, { includePrerelease: true }))
  if (!semver.prerelease(version)) assert.ok(semver.satisfies(version, pkg.engines.dsh))
}

// npm excludes prereleases from "*". Keep the known RC lines as additional
// peer alternatives while admitting every stable version, including 0.0.0.
for (const name of peerNames) {
  const range = pkg.peerDependencies[name]
  for (const version of ['0.0.0', '0.1.0', ...admitted]) {
    assert.ok(semver.satisfies(version, range), name + ' admits ' + version + ' under npm semantics')
  }
}

const work = mkdtempSync(join(tmpdir(), 'cm-host-peers-'))
try {
  for (const [label, manifest] of [['previous', previous], ['fixed', pkg]]) {
    const profile = join(work, label)
    const plugin = join(profile, 'node_modules', pkg.name)
    mkdirSync(plugin, { recursive: true })
    writeFileSync(join(profile, 'package.json'), JSON.stringify({ name: 'peer-profile-' + label, private: true, dsh: { profile: { bundles: [pkg.name] } } }))
    writeFileSync(join(plugin, 'package.json'), JSON.stringify(manifest))
    copyFileSync(new URL('../cordis.patch.yml', import.meta.url), join(plugin, 'cordis.patch.yml'))
    const loaded = loadProfileDirectory('dsh', profile, req.resolve('@deepseek-ai/dsh/package.json'))
    if (label === 'previous') {
      assert.equal(loaded.layers.length, 0)
      assert.equal(loaded.skippedBundles.length, 1)
      assert.ok(loaded.skippedBundles[0].reason.includes('incompatible with dsh ' + hostVersion))
    } else {
      assert.deepEqual(loaded.skippedBundles, [])
      assert.equal(loaded.layers.length, 1)
      assert.equal(loaded.layers[0].packageName, pkg.name)
      assert.ok(loaded.layers[0].patches.length > 0, 'startup includes the actual cost-meter bundle patch')
    }
  }
  console.log('[ok] #195: real host admission via engines.dsh and peers, unrestricted DSH versions and fixed bundle loading')
} finally {
  assert.equal(dirname(work), tmpdir())
  rmSync(work, { recursive: true, force: true })
}

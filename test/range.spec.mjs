/**
 * The peer range, decided the way the two package managers read it.
 *
 * A prerelease comparator is where npm and pnpm stop agreeing: with
 * `includePrerelease: false` (npm's reading, and the one a range gate uses) a
 * prerelease version satisfies a range only when the range names a comparator
 * with the same major.minor.patch; pnpm reads the same range with
 * `includePrerelease: true`. A single caret span therefore produces two
 * different admitted sets, and the plugin can look installable to the resolver
 * that installs it and uninstallable to the one that judges it.
 *
 * The fix is structural rather than cosmetic: one explicit union segment per
 * harness line, each with its own prerelease floor and a ceiling placed before
 * the next line's prereleases. The arms below are the reason to keep it that
 * way — they measure the agreement the segments exist to produce, so a later
 * "simplification" back to a caret span fails here rather than in a profile.
 *
 * The versions are the ones that matter to a user: the floor of each line, the
 * version the shipped report runs (0.2.2-rc.5), the current release, and the
 * prereleases just outside each segment that a too-wide span would swallow.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import semver from 'semver'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const RANGE = manifest.peerDependencies['@deepseek-ai/dsh-llm']

/** npm's reading: prereleases are excluded unless a comparator names their tuple. */
const asNpmReadsIt = version => semver.satisfies(version, RANGE)

/** pnpm's reading (`dsh plugin add` execa's pnpm, which passes includePrerelease). */
const asPnpmReadsIt = version => semver.satisfies(version, RANGE, { includePrerelease: true })

/** Every line the plugin intends to serve, at its floor. */
const ADMITTED = Object.freeze([
  '0.2.1-rc.2',
  '0.2.1-rc.5',
  '0.2.2-rc.5',
  '0.2.2',
  '0.2.3-alpha.4',
  '0.4.0-alpha.1',
  '0.4.0-rc.1',
  '0.4.0',
])

/**
 * The neighbours a too-wide segment would swallow: a prerelease below its own
 * line's floor, a prerelease above its own line's ceiling, the previous line's
 * final release, and the next major.
 */
const REJECTED = Object.freeze([
  '0.2.0',
  '0.2.1-rc.1',
  '0.2.2-rc.1',
  '0.2.2-rc.4',
  '0.2.3-alpha.3',
  '0.3.0',
  '0.4.0-alpha.0',
  '0.4.1-alpha.1',
  '0.4.1',
  '0.5.0',
  '0.1.9',
])

test('the range exists and names the borrowed package', () => {
  assert.equal(typeof RANGE, 'string')
  assert.ok(RANGE.length > 0)
})

test('npm and pnpm admit exactly the same versions', () => {
  const disagreements = [...ADMITTED, ...REJECTED]
    .filter(version => asNpmReadsIt(version) !== asPnpmReadsIt(version))
    .map(version => `${version}: npm=${asNpmReadsIt(version)} pnpm=${asPnpmReadsIt(version)}`)
  assert.deepEqual(disagreements, [], 'a version the two resolvers disagree about')
})

test('every line the plugin serves is admitted by both readings', () => {
  for (const version of ADMITTED) {
    assert.equal(asNpmReadsIt(version), true, `npm refuses ${version}`)
    assert.equal(asPnpmReadsIt(version), true, `pnpm refuses ${version}`)
  }
})

test('the versions just outside each segment are refused by both readings', () => {
  for (const version of REJECTED) {
    assert.equal(asNpmReadsIt(version), false, `npm admits ${version}`)
    assert.equal(asPnpmReadsIt(version), false, `pnpm admits ${version}`)
  }
})

test('the range is an explicit union, not one caret span', () => {
  // A caret span is what produced two admitted sets; the segments and their
  // prerelease floors are what make the two readings agree, so both are
  // structural properties worth pinning rather than incidental spelling.
  const segments = RANGE.split('||').map(segment => segment.trim())
  assert.ok(segments.length >= 3, 'one segment per harness line')
  for (const segment of segments) {
    assert.match(segment, />=\d+\.\d+\.\d+-/u, `segment has no explicit prerelease floor: ${segment}`)
    assert.match(segment, /</u, `segment has no ceiling: ${segment}`)
  }
  assert.ok(!RANGE.includes('^'), 'a caret span cannot express a per-line floor')
})

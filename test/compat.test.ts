import assert from 'node:assert/strict'
import { test } from 'node:test'
import path from 'node:path'
import { checkProjection, classify, relevantFiles, version } from '../scripts/compat.mjs'
import manifest from '../vendor/manifest.json' with { type: 'json' }

test('compatibility checks only accept exact package versions', () => {
  for (const tag of ['1.11.0', '0.3.0-rc.4', '0.3.0-b1-rc1']) assert.equal(version(tag), tag)
  for (const tag of [undefined, 'latest', '1.11', '1.1.1/path', '1.2.3;id', '../x', '1.2.3-'])
    assert.throws(() => version(tag))
})

test('review findings, missing evidence and failed checks cannot pass', () => {
  const result = (...statuses: string[]) => classify(statuses.map(status => ({ status })))
  assert.equal(result(), 'INCOMPLETE')
  assert.equal(result('SKIPPED'), 'INCOMPLETE')
  assert.equal(result('PASS'), 'PASS')
  assert.equal(result('PASS', 'REVIEW'), 'REVIEW')
  assert.equal(result('REVIEW', 'INCOMPLETE'), 'INCOMPLETE')
  assert.equal(result('INCOMPLETE', 'FAIL', 'PASS'), 'FAIL')
})

test('upstream review covers new engine modules and existing dependencies outside compaction', () => {
  const changes = ['packages/compaction/basic/src/new.ts', 'packages/core/session/src/index.ts',
    'packages/session/session-persistence-jsonl/src/format.ts', 'packages/llm/llm/src/attribution.ts']
  assert.deepEqual(relevantFiles([...changes, 'README.md', 'packages/compaction/basic/package.json'],
    [{ upstreamFile: changes.at(-1) }]), changes)
})

test('Pi message and projection drift are distinguished', () => {
  const sdk = path.resolve(import.meta.dirname, '../node_modules/@earendil-works/pi-coding-agent')
  const mismatches = checkProjection(sdk, manifest.pi)
  // The candidate can intentionally differ from the snapshot.
  assert.deepEqual(checkProjection(sdk, { ...manifest.pi, sha256: 'different' }),
    ['messages', ...mismatches.filter((key: string) => key !== 'messages')])
  assert.deepEqual(checkProjection(sdk, { ...manifest.pi, projection: { sha256: 'different' } }),
    [...mismatches.filter((key: string) => key !== 'session projection'), 'session projection'])
})

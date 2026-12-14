import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SessionManager } from '@earendil-works/pi-coding-agent'
import { recall } from '../src/history.ts'
import { JOURNAL } from '../src/bridge.ts'

test('recall crosses two checkpoints on the selected branch without following siblings', () => {
  const manager = SessionManager.inMemory()
  const add = (content: string) => manager.appendMessage({ role: 'user', content, timestamp: Date.now() })
  const first = add('原文' + 'x'.repeat(6000))
  const sibling = add('原文 on a sibling')
  manager.branch(first)
  const one = manager.appendCompaction('first summary', add('second'), 1000)
  const two = manager.appendCompaction('second summary', add('third'), 1000)
  const branch = manager.getBranch()
  assert.deepEqual(recall(branch, {}).results?.map(row => row.id), [two, one])
  assert.deepEqual(recall(branch, { query: '原文' }).results?.map(row => row.id), [first])
  assert.throws(() => recall(branch, { id: sibling }), /current branch/)
  assert.equal(recall(branch, { id: first }).nextOffset, 6000)
  assert.equal(recall(branch, { id: first, offset: 6000 }).text, 'xx')
  assert.equal(recall(branch, { id: one }).text, 'first summary')
})

test('journal preview excludes images, thinking, tool calls and previous recall results', () => {
  const branch: any[] = [
    { type: 'custom', customType: JOURNAL, id: 'a', data: { version: 1, before: ['x'],
      after: [{ message: { role: 'user', content: [{ type: 'text', text: '<compacted-summary>saved' }] } }] } },
    { type: 'message', id: 'b', message: { role: 'assistant', content: [
      { type: 'image', data: 'secret' }, { type: 'thinking', thinking: 'secret' },
      { type: 'toolCall', arguments: { text: 'secret' } }, { type: 'text', text: 'public' }] } },
    { type: 'message', id: 'c', message: { role: 'toolResult', toolName: 'dcp_history', content: [{ type: 'text', text: 'secret' }] } },
  ]
  assert.equal(recall(branch, {}).results?.[0]?.preview, '<compacted-summary>saved')
  assert.deepEqual(recall(branch, { query: 'secret' }).results, [])
  assert.equal(recall(branch, { id: 'b' }).text, 'public')
})

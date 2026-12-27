import { zstdCompressSync, zstdDecompressSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { applyMigration, findPiSources, planMigration, type MigrationOptions } from '../src/dsh/migration.ts'
import { readDshFile } from '../src/dsh/store.ts'
import { importPiToDsh } from '../src/dsh/import.ts'
import { applyReverseMigration, listDshSessions, planReverseMigration, probeDshBackends } from '../src/dsh/reverse-migration.ts'
import { resolvePiDestination } from '../src/dsh/pi-destination.ts'

for (const dshVersion of ['0.2.3-alpha.2', '0.4.0-rc.1'])
test(dshVersion + ' plan and apply require explicit paths and preserve conflicts and source changes', async () => {
  const temp = await fs.mkdtemp(path.join(tmpdir(), 'dcp-migration-test-'))
  try {
    const project = path.join(temp, 'Project 中文')
    const piHome = path.join(temp, 'pi')
    const source = path.join(piHome, 'sessions', 'project', 'session.jsonl')
    const dshHome = path.join(temp, 'dsh')
    for (const dir of [project, path.dirname(source), dshHome]) await fs.mkdir(dir, { recursive: true })
    const timestamp = new Date().toISOString()
    const header = { type: 'session', version: 3, id: 'source-id', cwd: project, timestamp }
    const user = {
      type: 'message', id: 'u', parentId: null, timestamp,
      message: { role: 'user', content: 'Migration fixture' },
    }
    const rows = [header, user].map(JSON.stringify).join('\n') + '\n'
    await fs.writeFile(source, rows)
    const listed = await findPiSources({ piHome, id: header.id })
    assert.deepEqual(listed.map(entry => entry.path), [source])
    const sessionRoot = path.join(dshHome, 'sessions')
    const options: MigrationOptions = {
      source, workspace: project, dshHome, sessionRoot,
      target: process.platform === 'win32' ? 'windows-desktop'
        : process.platform === 'linux' ? 'linux-desktop' : 'web',
      profile: 'desktop', dshVersion, encoding: 'plain',
    }
    await assert.rejects(planMigration({ ...options, profile: undefined }), /profile/)
    await assert.rejects(planMigration({ ...options, dshVersion: '0.4.0-alpha.3' }), /exact tested/)
    const first = await planMigration(options)
    await assert.rejects(fs.stat(sessionRoot), { code: 'ENOENT' })
    await assert.rejects(applyMigration(first, 'wrong'), /confirmation code/)
    await fs.appendFile(source, '\n')
    await assert.rejects(applyMigration(first, first.confirmation), /changed/)
    await assert.rejects(fs.stat(sessionRoot), { code: 'ENOENT' })
    const approved = await planMigration(options)
    const receipt = await applyMigration(approved, approved.confirmation)
    assert.equal(receipt.status, 'written')
    const original = await fs.readFile(receipt.output)
    await assert.rejects(planMigration(options), /already exists/)
    await assert.rejects(planMigration({ ...options, encoding: 'zstd' }), /different encoding/)
    const duplicate = await planMigration({ ...options, onConflict: 'copy' })
    assert.notEqual(duplicate.sessionId, first.sessionId)
    const second = await applyMigration(duplicate, duplicate.confirmation)
    assert.deepEqual(await fs.readFile(receipt.output), original)
    assert.equal((await readDshFile(second.output))?.header.id, duplicate.sessionId)

    const hybrid = path.join(temp, 'mixed.jsonl')
    const hybridRows = [
      { ...header, version: 4, timestamp: undefined, createdAt: Date.parse(timestamp) },
      { type: 'turn/start', seq: 0, data: { turn: 1 } },
      { type: 'model_change', id: 'model', timestamp, modelId: 'fixture-model', provider: 'fixture' },
      { ...user, parentId: 'model' },
    ].map(JSON.stringify).join('\n') + '\n'
    await fs.writeFile(hybrid, hybridRows)
    const portable = { source: hybrid, target: 'portable', exportDir: temp } as const
    await assert.rejects(planMigration(portable), /explicitly approve/)
    const recover = await planMigration({ ...portable, recoverPiEntries: true })
    assert.equal(recover.mirrorRows, 1)
    const exported = await applyMigration(recover, recover.confirmation)
    assert.equal(exported.status, 'exported')
    assert.equal(exported.attachmentHome, path.dirname(exported.output))
    assert.equal(await fs.readFile(hybrid, 'utf8'), hybridRows)
    await fs.mkdir(path.join(sessionRoot, '.segments'))
    await fs.writeFile(path.join(sessionRoot, '.segments', 'sessions.sqlite'), '')
    await assert.rejects(planMigration({ ...options, dshVersion: '0.3.0-rc.1' }), /SQLite/)
    await assert.rejects(listDshSessions({ project, dshHome, sessionRoot }), /SQLite/)
  } finally {
    await fs.rm(temp, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('DSH import validates profiles and opens the approved workspace history in Pi', async () => {
  const temp = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'dcp-reverse-test-')))
  const previousPiHome = process.env.PI_CODING_AGENT_DIR
  const previousSessionDir = process.env.PI_CODING_AGENT_SESSION_DIR
  delete process.env.PI_CODING_AGENT_SESSION_DIR
  try {
    const sourceWorkspace = path.join(temp, 'DSH project 中文')
    const workspace = path.join(temp, 'Pi project 中文')
    const piHome = path.join(temp, 'profile')
    process.env.PI_CODING_AGENT_DIR = piHome
    const dshHome = path.join(temp, 'dsh')
    const sessionRoot = path.join(temp, 'custom-store')
    for (const dir of [sourceWorkspace, path.join(workspace, '.pi'), piHome, dshHome])
      await fs.mkdir(dir, { recursive: true })
    assert.equal((await probeDshBackends(workspace)).status, 'no-configured-backend')
    await fs.writeFile(path.join(workspace, '.pi', 'dcp.json'), JSON.stringify({
      dshBackends: { desktop: { home: dshHome, sessionRoot }, missing: { home: path.join(temp, 'missing') } },
    }))
    assert.deepEqual((await probeDshBackends(workspace)).recorded.map(row => row.available), [false, false])
    await assert.rejects(listDshSessions({ project: workspace, backend: 'missing' }), /unavailable/)
    const source = path.join(temp, 'original.pi.jsonl')
    const timestamp = '2026-10-15T06:02:22.493Z'
    const header = { type: 'session', version: 3, id: 'dsh-source-id', cwd: sourceWorkspace, timestamp }
    const message = {
      type: 'message', id: 'u', parentId: null, timestamp,
      message: { role: 'user', content: 'Only the destination Pi project should list this migration' },
    }
    await fs.writeFile(source, JSON.stringify(header) + '\n' + JSON.stringify(message) + '\n')
    const exportReceipt = await importPiToDsh(source, sessionRoot, false, { dshHome })
    const original = await fs.readFile(exportReceipt.output)
    const store = { project: workspace, backend: 'desktop' }
    assert.deepEqual((await probeDshBackends(workspace)).recorded.map(row => row.available), [true, false])
    const listed = await listDshSessions({ ...store, cwd: sourceWorkspace })
    assert.equal(listed.total, 1)
    assert.equal(listed.sessions[0]?.id, header.id)
    assert.equal((await listDshSessions({ ...store, offset: 1 })).sessions.length, 0)
    assert.equal((await listDshSessions({ project: workspace, dshHome, sessionRoot })).total, 1)
    const options = { ...store, id: header.id, workspace, piHome }
    const { sdk, sessionDir } = await resolvePiDestination(options)
    const plan = await planReverseMigration(options)
    assert.equal(plan.workspace, workspace)
    assert.equal(path.dirname(plan.output), sessionDir)
    await assert.rejects(fs.stat(sessionDir), { code: 'ENOENT' })
    await assert.rejects(applyReverseMigration(plan, 'wrong'), /confirmation code/)
    await fs.appendFile(exportReceipt.output, Buffer.from([0]))
    await assert.rejects(applyReverseMigration(plan, plan.confirmation), /changed/)
    await assert.rejects(fs.stat(sessionDir), { code: 'ENOENT' })
    await fs.writeFile(exportReceipt.output, original)
    const receipt = await applyReverseMigration(plan, plan.confirmation)
    assert.equal(receipt.status, 'verified')
    assert.equal(receipt.messages, 1)
    const before = await fs.readFile(receipt.output)
    assert.equal(JSON.parse(before.toString().split('\n', 1)[0]!).cwd, workspace)
    assert.equal(sdk.SessionManager.open(receipt.output).buildSessionProjection().messages[0]?.content, message.message.content)
    assert.ok((await sdk.SessionManager.list(workspace)).some(item => item.id === header.id))
    assert.ok(!(await sdk.SessionManager.list(sourceWorkspace)).some(item => item.id === header.id))
    await assert.rejects(planReverseMigration(options), /already has session/)
    const copy = await planReverseMigration({ ...options, onConflict: 'copy' })
    assert.notEqual(copy.sessionId, receipt.sessionId)
    assert.equal((await applyReverseMigration(copy, copy.confirmation)).status, 'verified')
    assert.deepEqual(await fs.readFile(receipt.output), before)
    assert.deepEqual(await fs.readFile(exportReceipt.output), original)

    const rows = zstdDecompressSync(original).toString().split('\n')
    rows[0] = JSON.stringify({ ...JSON.parse(rows[0]!), origin: 'rewind', parentSession: 'parent' })
    await fs.writeFile(exportReceipt.output, zstdCompressSync(Buffer.from(rows.join('\n'))))
    const rewind = await planReverseMigration({ ...options, onConflict: 'copy' })
    assert.match(rewind.contextNotice!, /Rewound/)
    const rewound = await applyReverseMigration(rewind, rewind.confirmation)
    assert.equal(rewound.status, 'verified')
    assert.equal(rewound.messages, 1)
  } finally {
    if (previousPiHome === undefined) delete process.env.PI_CODING_AGENT_DIR
    else process.env.PI_CODING_AGENT_DIR = previousPiHome
    if (previousSessionDir !== undefined) process.env.PI_CODING_AGENT_SESSION_DIR = previousSessionDir
    await fs.rm(temp, { recursive: true, force: true, maxRetries: 5 })
  }
})

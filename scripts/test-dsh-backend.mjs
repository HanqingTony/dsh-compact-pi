/** Exercise the actual released JSONL backend and the Pi picker without provider calls. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { zstdDecompressSync } from 'node:zlib'
import sharp from 'sharp'

const version = process.env.DCP_TEST_DSH_VERSION ?? '0.4.0-rc.1'
const producer = process.env.DCP_TEST_EXPORT_VERSION ?? version
const backendPackage = '@deepseek-ai/dsh-session-persistence-jsonl'
const cli = path.resolve(import.meta.dirname, '../dist/dcp-session.mjs')
const moduleAt = (file) => import(pathToFileURL(file).href)

async function runBackendTest() {
  if (!process.env.npm_execpath) throw new Error('Run with npm run test:dsh-backend')
  const root = await mkdtemp(path.join(tmpdir(), 'dcp-backend-'))
  try {
    execFileSync(process.execPath, [process.env.npm_execpath, 'install', '--prefix', path.join(root, 'upstream'),
      '--ignore-scripts', '--no-audit', '--no-fund', `${backendPackage}@${version}`], { stdio: 'inherit' })
    // Windows keeps the backend's native addon mapped until the process exits.
    execFileSync(process.execPath, [import.meta.filename, root], { stdio: 'inherit' })
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 5 })
  }
}

async function exerciseBackend(root) {
  const run = (command, ...args) => JSON.parse(execFileSync(process.execPath, [cli, command, ...args], {
    cwd: root, encoding: 'utf8', env: { ...process.env, PI_CODING_AGENT_DIR: path.join(root, 'unused-pi-home') },
  }))
  const packages = path.join(root, 'upstream')
  const fromBackend = createRequire(path.join(packages, 'node_modules', backendPackage, 'package.json'))
  const { Context } = await moduleAt(fromBackend.resolve('@deepseek-ai/cordis'))
  const persistence = await moduleAt(fromBackend.resolve(backendPackage))
  const image = {
    type: 'image', mimeType: 'image/png',
    data: (await sharp({ create: { width: 10, height: 10, channels: 3, background: 'red' } }).png().toBuffer()).toString('base64'),
  }

  for (const encoding of ['plain', 'zstd']) {
    const workspace = path.join(root, encoding)
    const dshHome = path.join(workspace, 'dsh')
    const sessionRoot = path.join(dshHome, 'sessions')
    const piHome = path.join(workspace, 'pi')
    await mkdir(dshHome, { recursive: true })
    const timestamp = new Date().toISOString()
    const id = `dcp-backend-${encoding}`
    const input = path.join(workspace, 'input.jsonl')
    const rows = [
      { type: 'session', version: 3, id, timestamp, cwd: workspace },
      { type: 'message', id: 'first', parentId: null, timestamp,
        message: { role: 'user', content: [{ type: 'text', text: 'synthetic image task' }, image], timestamp: Date.parse(timestamp) } },
    ]
    await writeFile(input, rows.map(row => JSON.stringify(row)).join('\n') + '\n')
    const outgoing = path.join(workspace, 'outgoing.json')
    const planArgs = (target) => ['migrate', 'plan', '--source', input, '--target', 'tui', '--profile', 'test',
      '--dsh-version', target, '--encoding', encoding, '--dsh-home', dshHome, '--session-root', sessionRoot,
      '--workspace', workspace, '--plan-file', outgoing]
    if (producer !== version) {
      // Only exercise cross-version reading after proving the direct gate is closed.
      assert.throws(() => run(...planArgs(version)), /Confirm an exact tested DSH backend version/)
      console.log(`Direct target ${version} rejected. Testing ${producer} fixture on ${version} only.`)
    }
    const plan = run(...planArgs(producer))
    run('migrate', 'apply', '--plan-file', outgoing, '--confirm', plan.confirmation)
    console.log(`DSH ${version} ${encoding}: export written, opening with the official backend`)

    const ctx = new Context()
    try {
      await ctx.plugin(persistence, { root: sessionRoot, compression: encoding === 'plain' ? 'none' : 'zstd' })
      const backend = ctx.get('sessionPersistence')
      assert.ok((await backend.list()).some(entry => entry.header.id === id), 'DSH picker cannot list the export')
      const handle = await backend.open(id, 'write')
      try {
        const { events } = await handle.read()
        assert.ok(events.some(event => event.data?.content?.some(block => block.type === 'image')))
        console.log(`DSH ${version} ${encoding}: backend listed and opened the export with its image`)
        const importArgs = ['import-dsh', 'plan', '--dsh-home', dshHome, '--id', id, '--workspace', workspace, '--pi-home', piHome]
        const exactFile = path.join(workspace, 'exact.json')
        const exact = run(...importArgs, '--plan-file', exactFile)
        assert.equal(exact.contextNotice, undefined)
        const restored = run('import-dsh', 'apply', '--plan-file', exactFile, '--confirm', exact.confirmation)
        // Import writes the approved workspace's canonical path, including Windows short-path aliases.
        const canonicalWorkspace = await realpath(workspace)
        assert.deepEqual((await readFile(restored.output, 'utf8')).trim().split('\n').map(JSON.parse), [
          { ...rows[0], cwd: canonicalWorkspace }, rows[1],
        ])
        const turn = Math.max(0, ...events.filter(event => event.type === 'turn/start').map(event => event.data.turn)) + 1
        await handle.append([
          { type: 'turn/start', seq: events.length, time: Date.now(), data: { turn } },
          { type: 'user/message', seq: events.length + 1, time: Date.now(), surfaceOp: 'append', sourceEventSeqs: [0, 1, 2],
            data: { role: 'user', id: 'continued', source: { kind: 'user' }, content: [{ type: 'text', text: 'continued in DSH' }] } },
        ])
        await handle.flush()
        const bytes = await readFile(plan.output)
        const physical = encoding === 'zstd' ? zstdDecompressSync(bytes) : bytes
        assert.deepEqual(JSON.parse(physical.toString().trim().split('\n').at(-1)).sourceEventSeqs, [[0, 2]])
        const continuedFile = path.join(workspace, 'continued.json')
        const continued = run(...importArgs, '--on-conflict', 'copy', '--plan-file', continuedFile)
        assert.match(continued.contextNotice, /active DSH context/)
        const receipt = run('import-dsh', 'apply', '--plan-file', continuedFile, '--confirm', continued.confirmation)
        assert.equal(receipt.status, 'verified')
        const restoredHistory = await readFile(receipt.output, 'utf8')
        assert.match(restoredHistory, /continued in DSH/)
        assert.match(restoredHistory, /image\/png/)
      } finally {
        await handle.close()
      }
    } finally {
      await ctx.fiber.dispose()
    }
    console.log(`DSH ${version} ${encoding}: real backend listing, Pi archive round-trip, continuation, and retained image passed`)
  }
}

const fixtureRoot = process.argv[2]
if (fixtureRoot) await exerciseBackend(fixtureRoot)
else await runBackendTest()

/** Read-only upgrade rehearsal. All installs and synthetic sessions live in a disposable checkout. */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { extractPiProjection } from './pi-projection.mjs'

const root = path.resolve(import.meta.dirname, '..')
const pi = '@earendil-works/pi-coding-agent'
const json = file => JSON.parse(readFileSync(file, 'utf8'))
const pkg = json(path.join(root, 'package.json'))
const pinned = pkg.devDependencies[pi]
const sha = input => createHash('sha256').update(input).digest('hex')

export function version(value) {
  if (!/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9]+(?:[.-][a-zA-Z0-9]+)*)?$/.test(value))
    throw new Error(`Expected exact version, got ${value}`)
  return value
}

export function classify(steps) {
  if (steps.some(s => s.status === 'FAIL')) return 'FAIL'
  if (!steps.length || steps.some(s => !['PASS', 'REVIEW'].includes(s.status))) return 'INCOMPLETE'
  return steps.some(s => s.status === 'REVIEW') ? 'REVIEW' : 'PASS'
}

export function relevantFiles(files, inputs) {
  const sources = new Set(inputs.map(input => input.upstreamFile))
  return files.filter(file => !file.endsWith('/package.json') && (sources.has(file) ||
    /^packages\/(?:compaction\/[^/]+|core\/session|session\/session-[^/]+)\/src\//.test(file)))
}

export function checkProjection(piDir, snapshot) {
  const { piMessages, piProjection } = extractPiProjection(piDir)
  return [sha(piMessages) !== snapshot.sha256 && 'messages',
    sha(piProjection) !== snapshot.projection.sha256 && 'session projection'].filter(Boolean)
}

async function request(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(25000) })
  if (!response.ok) throw new Error(`${url} HTTP ${response.status}`)
  return response.json()
}

function markdown(report) {
  const lines = [
    '# DCP compatibility · ' + report.result, '',
    `${report.date} · ${report.platform} · Node ${report.node} · DCP ${pkg.version} · ${report.commit}`,
    '', `Pi ${pinned} → ${report.pi ?? '?'} · DSH ${report.engine ?? '?'} → ${report.dsh ?? '?'}`,
    '', '| Check | Result | Evidence |', '|---|---|---|',
  ]
  for (const { name, status, detail } of report.steps)
    lines.push(`| ${name} | ${status} | ${detail.replaceAll('|', '\\|').replace(/\s+/g, ' ')} |`)
  return [...lines, '', 'Synthetic sessions and stub providers only. No UI or live summary quality checks.',
    'DSH source comparison and backend interoperability do not certify a new bundled engine or direct target.',
    'Host tests use legacy peer resolution where needed. See the separate npm co-install check.', ''].join('\n')
}

async function main() {
  const { values } = parseArgs({ options: {
    pi: { type: 'string' }, dsh: { type: 'string' }, out: { type: 'string' },
    'pi-only': { type: 'boolean' }, strict: { type: 'boolean' },
  } })
  values.pi ||= process.env.DCP_COMPAT_PI || undefined
  values.dsh ||= process.env.DCP_COMPAT_DSH || undefined
  if (values.dsh && values['pi-only']) throw new Error('Choose --dsh or --pi-only')
  if (values.pi) version(values.pi)
  if (values.dsh) version(values.dsh)
  if (!process.env.npm_execpath) throw new Error('Start with npm run compat')
  const date = new Date().toISOString()
  const out = path.resolve(values.out ?? path.join(root, '.compat'), date.replace(/[:.]/g, '-'))
  mkdirSync(out, { recursive: true })
  const temp = mkdtempSync(path.join(tmpdir(), 'dcp-compat-'))
  const repo = path.join(temp, 'repo')
  const home = path.join(temp, 'home')
  mkdirSync(home)
  const env = { ...process.env, HOME: home, USERPROFILE: home, PI_TELEMETRY: '0',
    PI_CODING_AGENT_DIR: path.join(home, 'agent'), DSH_HOME: path.join(home, 'dsh'),
    npm_config_prefer_offline: 'true', npm_config_cache: path.join(temp, 'cache'), npm_config_userconfig: path.join(home, '.npmrc'),
    npm_config_registry: 'https://registry.npmjs.org/', GIT_TERMINAL_PROMPT: '0',
  }
  for (const key of Object.keys(env)) {
    if (/^(DCP_TEST_|PI_CODING_AGENT_SESSION_DIR|npm_config_(?:legacy_peer_deps|prefix|local_prefix)|GIT_(?:DIR|INDEX_FILE|WORK_TREE)$)/i.test(key)) delete env[key]
  }
  const report = { date, node: process.version, platform: process.platform, dcp: pkg.version,
    pinned, commit: 'unknown', steps: [] }
  const save = () => {
    writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n')
    writeFileSync(path.join(out, 'report.md'), markdown(report))
  }
  function add(name, status, detail) {
    report.steps.push({ name, status, detail })
    console.log(`[${status}] ${name}  ${detail}`)
  }
  function run(bin, args, cwd = repo, extra = {}) {
    return execFileSync(bin, args, { cwd, env: { ...env, ...extra }, encoding: 'utf8',
      stdio: 'pipe', timeout: 600000, maxBuffer: 16 * 1024 * 1024 }).trim()
  }
  const node = (...args) => run(process.execPath, args)
  const npm = (args, extra) => run(process.execPath, [process.env.npm_execpath, ...args], repo, extra)
  const git = (cwd, ...args) => run('git', args, cwd)
  async function step(name, fn, failure = 'FAIL') {
    console.log('Checking ' + name)
    try {
      const result = await fn()
      add(name, result?.review ? 'REVIEW' : 'PASS', result?.review || result || 'OK')
      return true
    } catch (error) {
      const raw = String(error.stdout || '') + '\n' + String(error.stderr || error.message)
      const text = raw.replaceAll(temp, '<temp>').replace(/\x1B\[[0-9;]*m/g, '')
      const infra = /EAI_AGAIN|ENOTFOUND|ETIMEDOUT|ECONNRESET|EINTEGRITY|ECONNREFUSED|fetch failed|npm error code E(?:404|5\d\d)|bad object|invalid object name/i.test(text)
      const hint = text.split(/\r?\n/).filter(line => /error|✖|failed|fatal|timeout/i.test(line)).slice(0, 4).join(' ')
      add(name, infra ? 'INCOMPLETE' : failure, (hint || text.trim()).slice(0, 520))
      console.error(text.slice(-1500))
      return false
    }
  }
  const summary = log => log.split(/\r?\n/).filter(line => /ℹ (tests|pass|fail|skipped) | passed[:\s]| passed$/.test(line)).join(' · ')
  async function discover(key, packageName, project) {
    const tags = await request('https://registry.npmjs.org/-/package/' + packageName.replace('/', '%2f') + '/dist-tags')
    const chosen = version(values[key] ?? tags.latest)
    report[key] = chosen
    report[key + 'Tags'] = tags
    add(key + ' npm', 'PASS', `${JSON.stringify(tags)} → ${chosen}`)
    await step(key + ' release', async () => {
      const tag = (key === 'pi' ? 'v' : 'dsh-v') + chosen
      const release = await request(`https://api.github.com/repos/${project}/releases/tags/${tag}`)
      if (release.tag_name !== tag || release.draft) throw new Error('Release tag mismatch')
      return `${release.prerelease ? 'prerelease' : 'stable'} · ${release.published_at} · ${release.html_url}`
    }, 'INCOMPLETE')
  }
  function snapshotSource() {
    // Keep Git history for the old-session fixtures and include newly generated vendor snapshots.
    git(temp, 'clone', '--quiet', '--no-local', '--no-checkout', root, repo)
    report.commit = git(repo, 'rev-parse', 'HEAD')
    const files = git(root, 'ls-files', '-z').split('\0').filter(Boolean)
    const snapshots = git(root, 'ls-files', '-z', '--others', '--exclude-standard', '--', 'vendor/')
    files.push(...snapshots.split('\0').filter(file => /^vendor\/v[0-9][^/]+\//.test(file)))
    for (const file of new Set([...files, 'scripts/compat.mjs', 'scripts/pi-projection.mjs', 'test/compat.test.ts'])) {
      const src = path.join(root, file)
      if (!existsSync(src)) continue
      const dest = path.join(repo, file)
      mkdirSync(path.dirname(dest), { recursive: true })
      copyFileSync(src, dest)
    }
    const dirty = git(root, 'status', '--porcelain', '--', 'package*.json', 'test', 'scripts', 'src', 'bin', 'vendor', 'dist')
    return report.commit.slice(0, 12) + (dirty ? ' + local changes' : '')
  }
  function compareDsh(snapshot) {
    const upstream = path.join(temp, 'upstream')
    git(temp, 'init', '--quiet', '--bare', upstream)
    const ref = v => 'refs/tags/dsh-v' + v
    const refs = [ref(snapshot.version), ref(report.dsh)]
    git(upstream, 'fetch', '--quiet', '--depth=1', '--filter=blob:none', '--no-tags',
      'https://github.com/deepseek-ai/deepseek-harness.git', ...refs.map(tag => tag + ':' + tag))
    if (git(upstream, 'rev-parse', refs[0] + '^{commit}') !== snapshot.commit)
      throw new Error('Bundled source tag changed')
    report.dshCommit = git(upstream, 'rev-parse', refs[1] + '^{commit}')
    const files = git(upstream, 'diff', '--no-renames', '--name-only', ...refs).split('\n').filter(Boolean)
    const changed = relevantFiles(files, snapshot.inputs)
    report.sourceChanges = changed
    const evidence = `${report.dshCommit.slice(0, 12)} · ${changed.length} relevant source paths changed (excludes package metadata and lockfile)`
    return changed.length ? { review: evidence + ' · ' + changed.slice(0, 5).join(', ') } : evidence
  }
  function backend(target, producer = target) {
    const log = npm(['run', 'test:dsh-backend'], {
      DCP_TEST_DSH_VERSION: target, DCP_TEST_EXPORT_VERSION: producer,
    })
    const detail = summary(log)
    return producer === target ? detail : { review: `Direct target rejected. ${producer} export read by ${target}. ${detail}` }
  }
  async function rehearse() {
    if (!await step('Checkout', snapshotSource, 'INCOMPLETE')) return
    const { engineInfo, engineVersions } = await import('../src/dsh/engines.ts')
    const snapshot = engineInfo()
    report.engine = snapshot.version
    if (!await step('Pi discovery', () => discover('pi', pi, 'earendil-works/pi'), 'INCOMPLETE')) return
    if (!values['pi-only'])
      await step('DSH discovery', () => discover('dsh', '@deepseek-ai/dsh', 'deepseek-ai/deepseek-harness'), 'INCOMPLETE')
    const candidate = report.pi
    if (candidate !== pkg.peerDependencies[pi])
      add('Declared Pi support', 'REVIEW', 'Current optional peer: ' + pkg.peerDependencies[pi])
    const common = ['--no-fund', '--no-audit', '--ignore-scripts']
    if (!await step('Locked dependencies', () => { npm(['ci', ...common]) }, 'INCOMPLETE')) return
    const piDir = path.join(repo, 'node_modules', pi)
    function checkHost(expected) {
      for (const name of [pi, '@earendil-works/pi-ai', '@earendil-works/pi-agent-core']) {
        const actual = json(path.join(repo, 'node_modules', name, 'package.json')).version
        if (actual !== expected) throw new Error(`${name} resolved to ${actual}, expected ${expected}`)
      }
    }
    if (!await step('Baseline ' + pinned, () => {
      checkHost(pinned)
      return summary(npm(['run', 'check']))
    }, 'INCOMPLETE')) return
    await step('Baseline package', () => summary(npm(['run', 'test:package'])))
    const tarball = path.join(repo, `dsh-compact-pi-${pkg.version}.tgz`)
    await step('npm co-install', () => {
      const project = path.join(temp, 'co-install')
      mkdirSync(project)
      try {
        npm(['install', '--prefix', project, '--dry-run', '--legacy-peer-deps=false', ...common,
          pi + '@' + candidate, tarball])
      } catch (error) {
        if (error.stderr?.includes('ERESOLVE') && error.stderr.includes('peerOptional ' + pi + '@'))
          return { review: `ERESOLVE · optional Pi peer is ${pkg.peerDependencies[pi]}. Same-project npm install conflicts with ${candidate}.` }
        throw error
      }
    })
    await step('Upgrade and resume', () => summary(npm(['run', 'test:resume', '--', candidate])))
    if (candidate !== pinned) {
      if (!await step('Candidate dependencies', () => {
        npm(['install', '--no-save', '--legacy-peer-deps', ...common, pi + '@' + candidate])
        checkHost(candidate)
      }, 'INCOMPLETE')) return
      await step('Candidate types', () => { npm(['run', 'typecheck']) })
      await step('Candidate regression', () => summary(npm(['test'])))
      await step('Candidate package', () => summary(npm(['run', 'test:package'])))
    }
    await step('Pi install from npm', async () => {
      const published = version((await request('https://registry.npmjs.org/-/package/dsh-compact-pi/dist-tags')).latest)
      const agent = path.join(temp, 'install-agent')
      const cwd = path.join(temp, 'empty-project')
      mkdirSync(cwd)
      const cli = path.join(piDir, json(path.join(piDir, 'package.json')).bin.pi)
      const source = 'npm:dsh-compact-pi@' + published
      run(process.execPath, [cli, 'install', source], cwd, { PI_CODING_AGENT_DIR: agent })
      const installed = json(path.join(agent, 'npm/node_modules/dsh-compact-pi/package.json'))
      if (installed.version !== published) throw new Error('Unexpected installed package version')
      return `Pi ${candidate} installed ${source} in a separate agent home`
    })
    await step('Offline Pi projection', () => {
      const changed = checkProjection(piDir, json(path.join(repo, 'vendor/manifest.json')).pi)
      return changed.length ? { review: 'Inspect vendored ' + changed.join(', ') } : 'Message and projection hashes match'
    })
    // New compression engines need not be certified persistence targets.
    const targets = JSON.parse(node('--import', 'tsx', '--input-type=module', '-e',
      "import { dshVersions } from './src/dsh/migration.ts'; console.log(JSON.stringify(dshVersions))"))
    const producer = version(targets.at(-1))
    await step('DSH ' + producer, () => backend(producer))
    if (report.dsh) {
      if (report.dsh !== snapshot.version)
        await step('DSH source comparison', () => compareDsh(snapshot), 'INCOMPLETE')
      add('DSH engine', engineVersions.includes(report.dsh) ? 'PASS' : 'REVIEW',
        'Bundled engines: ' + engineVersions.join(', '))
      if (report.dsh !== producer)
        await step('DSH ' + report.dsh, () =>
          backend(report.dsh, targets.includes(report.dsh) ? report.dsh : producer))
    }
  }
  try {
    await rehearse()
  } catch (error) {
    add('Runner', 'INCOMPLETE', error.message)
  } finally {
    await step('Cleanup', () => rmSync(temp, { recursive: true, force: true, maxRetries: 5 }), 'INCOMPLETE')
    report.result = classify(report.steps)
    save()
    console.log(`${report.result} · ${path.join(out, 'report.md')}`)
    if (['FAIL', 'INCOMPLETE'].includes(report.result)) process.exitCode = 1
    if (values.strict && report.result === 'REVIEW') process.exitCode = 2
  }
}

if (import.meta.main) await main()

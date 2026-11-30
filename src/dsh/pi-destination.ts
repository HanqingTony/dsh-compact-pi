import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { absolute, directory, targetRoot } from './migration.ts'

type PiSdk = typeof import('@earendil-works/pi-coding-agent')
const piPackage = '@earendil-works/pi-coding-agent'

async function installedPi(): Promise<PiSdk> {
  // CLI installation and Pi can live in separate npm/pnpm prefixes.
  for (const folder of (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)) {
    const command = path.resolve(folder, 'pi')
    const entrypoints = [path.join(folder, 'node_modules', piPackage, 'dist', 'index.js')]
    try {
      const real = await fs.realpath(command)
      const dist = path.dirname(real)
      if (real.endsWith('.js')) entrypoints.push(path.join(dist, 'index.js'), path.join(dist, '..', 'index.js'))
      else {
        const handle = await fs.open(real, 'r')
        try {
          const buffer = Buffer.alloc(16384)
          const { bytesRead } = await handle.read(buffer)
          const target = /^# cmd-shim-target=(.+)$/m.exec(buffer.subarray(0, bytesRead).toString())?.[1]?.trim()
          if (target && path.isAbsolute(target))
            entrypoints.unshift(path.join(path.dirname(target), '..', 'index.js'), path.join(path.dirname(target), 'index.js'))
        } finally {
          await handle.close()
        }
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    for (const file of entrypoints) {
      try {
        if (!(await fs.stat(file)).isFile()) continue
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
        throw error
      }
      const sdk = await import(pathToFileURL(file).href)
      if (sdk.SessionManager && sdk.SettingsManager) return sdk
    }
  }
  const sdk = await import(piPackage).catch(() => undefined)
  if (sdk) return sdk
  throw new Error('Cannot load the local Pi session manager. Run with Pi installed on this host and on PATH.')
}

export async function resolvePiDestination(options: { workspace: string; piHome?: string; sessionDir?: string }) {
  const workspace = await directory(options.workspace, 'Pi workspace')
  const sdk = await installedPi()
  const piHome = absolute(options.piHome ?? sdk.getAgentDir(), 'Pi agent home')
  const sessionDirectory = options.sessionDir ?? (process.env.PI_CODING_AGENT_SESSION_DIR ||
    sdk.SettingsManager.create(workspace, piHome).getSessionDir())
  // Pi derives this project key from the absolute cwd. Its internal helper also
  // creates the directory, so use the same key without writing during preview.
  const key = `--${workspace.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-')}--`
  const configuredDir = sessionDirectory && !options.sessionDir
    ? path.resolve(workspace, sessionDirectory.replace(/^~(?=[/\\]|$)/, homedir()))
    : sessionDirectory
  const sessionDir = await targetRoot(configuredDir ?? path.join(piHome, 'sessions', key))
  let parent = sessionDir
  for (;;) {
    try {
      await fs.access(parent, fs.constants.W_OK | fs.constants.X_OK)
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || parent === path.dirname(parent)) throw error
      parent = path.dirname(parent)
    }
  }
  const launchArgs = options.sessionDir ? ['--session-dir', sessionDir] : []
  return { workspace, piHome, sessionDir, sessionDirSource: options.sessionDir ? 'explicit' : configuredDir ? 'configured' : 'project', launchArgs, sdk }
}

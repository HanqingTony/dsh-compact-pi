/** Reject accidental changes to either pinned upstream runtime. */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { snapshotDirectories, sha } from './dsh-vendor-lib.mjs'

const vendor = path.resolve(import.meta.dirname, '../vendor')
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const packageInfo = json(path.join(vendor, '../package.json'))
const hash = (file) => sha(readFileSync(file))
let upstream, upstreamVersion
if (process.argv[2] === '--upstream') {
  upstream = path.resolve(process.argv[3] ?? '../deepseek-harness')
  upstreamVersion = json(path.join(upstream, 'packages/compaction/compaction-basic/package.json')).version
}
let verified = false
for (const directory of snapshotDirectories) {
  const root = path.join(vendor, directory)
  const manifest = json(path.join(root, 'manifest.json'))
  const source = path.join(root, manifest.sourceDirectory)
  const attachment = json(path.join(source, 'packages/attachment/attachment-local/package.json'))
  if (packageInfo.dependencies?.sharp !== attachment.dependencies.sharp)
    throw new Error(`DSH ${manifest.version} attachment-local requires sharp ${attachment.dependencies.sharp}`)
  for (const [file, expected] of [
    ['dsh-runtime.mjs', manifest.runtimeSha256],
    ['pi-messages.mjs', manifest.pi.sha256],
    ['pi-session-projection.mjs', manifest.pi.projection.sha256],
    ...manifest.inputs.map(input => [path.join(manifest.sourceDirectory, input.file), input.sha256]),
  ]) {
    if (hash(path.join(root, file)) !== expected)
      throw new Error(`${file} differs from the DSH ${manifest.version} snapshot; resync with npm run vendor:dsh`)
  }
  if (upstream && manifest.version === upstreamVersion) {
    for (const input of manifest.inputs)
      if (hash(path.join(upstream, input.upstreamFile)) !== input.sha256)
        throw new Error(`Snapshot differs from upstream: ${input.upstreamFile}`)
    console.log(`Verified DSH ${manifest.version}: ${manifest.inputs.length} files byte-for-byte against upstream.`)
    verified = true
  }
}
if (upstream && !verified) throw new Error(`No snapshot for DSH ${upstreamVersion}`)

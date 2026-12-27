import { readFileSync } from 'node:fs'
import path from 'node:path'

// Use the exact same extraction for vendoring and upgrade checks.
export function extractPiProjection(piRoot) {
  const piMessages = readFileSync(
    path.join(piRoot, 'dist/core/messages.js'),
    'utf8',
  ).replace('//# sourceMappingURL=messages.js.map', '')
  const projectionFile = 'dist/core/session-manager.js'
  const piManager = readFileSync(path.join(piRoot, projectionFile), 'utf8')
  const start = piManager.indexOf('function buildEntryIndex(')
  const end = piManager.indexOf('/** Build the finalized model context', start)
  if (start < 0 || end < 0) throw new Error('Cannot locate pi session projection')
  const piProjection =
    "import { createCustomMessage, createBranchSummaryMessage, createCompactionSummaryMessage } from './pi-messages.mjs'\n" +
    piManager.slice(start, end) + 'export { buildSessionPath }\n'
  return { piMessages, piProjection, projectionFile }
}

// The plugin as Codex installs it: plugin/ copied on its own. See mcp-server-cards' harness.ts bundleChecks.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { bundleChecks } from '../../../server-cards/codex/test/harness'

// This file runs from test/.build/, two levels below the package.
const ROOT = fileURLToPath(new URL('../..', import.meta.url))

bundleChecks(ROOT, 'ard-discovery', './polyfills/ard/codex/plugin', ['ard_discover', 'ard_search', 'add_mcp_server'])

// Each Claude Code mod loads only its own folder, so the rule is in both.
test('ARD and Server Cards order the versions of an entry by the same rule', () => {
  const read = (family: string) => readFileSync(join(ROOT, '..', '..', family, 'claude-code', 'mod', 'hooks', 'versions.ts'), 'utf8')
  assert.equal(read('ard'), read('server-cards'))
})

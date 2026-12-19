const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  { execFileSync } = require('node:child_process')
test('agent can recover a blocked task and cannot approve missing gate evidence', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-agent-'))
  try {
    for (const f of ['docs/agent', 'docs/implementation', 'spec/reference'])
      fs.cpSync(f, path.join(cwd, f), { recursive: true })
    const call = (...args) =>
      execFileSync(process.execPath, [path.resolve('scripts/agent.mjs'), ...args], {
        cwd,
        encoding: 'utf8',
        stdio: 'pipe',
      })
    assert.match(call('op', 'post_quotations_id_accept'), /quote_acceptance/)
    assert.match(call('rule', 'BR-CST-04'), /evidence/)
    call(
      'save',
      '01.01',
      'blocked',
      'Checked',
      'Fix',
      'docs/implementation/tasks.tsv',
      'unknown',
      'Test conflict',
    )
    assert.match(call('resume'), /Test conflict/)
    assert.throws(() => call('save', '00.99', 'accepted', 'No evidence', 'Next'))
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true })
  }
})

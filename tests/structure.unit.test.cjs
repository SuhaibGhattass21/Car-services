const { test } = require('node:test'),
  assert = require('node:assert/strict')
const load = () => import('../scripts/structure.mjs')

test('structure: only modules with a module file are checked', async () => {
  const { layoutProblems, restructuredModules } = await load()
  const old = ['modules/jobs/domain/job.ts', 'modules/jobs/application/jobs.ts']
  assert.deepEqual(layoutProblems(old), [])
  assert.deepEqual([...restructuredModules([...old, 'modules/health/health.module.ts'])], ['health'])
})

test('structure: a restructured module must follow the layout', async () => {
  const { layoutProblems } = await load()
  const mod = 'modules/jobs/jobs.module.ts'
  const ok = [
    mod,
    'modules/jobs/domain/entities/job.entity.ts',
    'modules/jobs/domain/enums/job-state.enum.ts',
    'modules/jobs/domain/value-objects/triage.vo.ts',
    'modules/jobs/domain/rules/hazard.rules.ts',
    'modules/jobs/domain/errors/job.errors.ts',
    'modules/jobs/application/ports/job.port.ts',
    'modules/jobs/application/services/terminate-job.service.ts',
    'modules/jobs/application/dto/terminate-job.dto.ts',
    'modules/jobs/infrastructure/persistence/job.repository.ts',
    'modules/jobs/infrastructure/adapters/sms.adapter.ts',
    'modules/jobs/presentation/controllers/jobs.controller.ts',
    'modules/jobs/presentation/mappers/job.mapper.ts',
    'modules/jobs/presentation/middleware/session.middleware.ts',
  ]
  assert.deepEqual(layoutProblems(ok), [])
  assert.deepEqual(layoutProblems(ok.map((f) => f.replace(/\//g, '\\'))), [], 'Windows separators')
  for (const f of [
    'modules/jobs/domain/job.ts',
    'modules/jobs/domain/entities/job.ts',
    'modules/jobs/application/services/terminate-job.ts',
    'modules/jobs/application/services/TerminateJob.service.ts',
    'modules/jobs/presentation/job.controller.ts',
    'modules/jobs/extra/thing.service.ts',
  ])
    assert.equal(layoutProblems([mod, f]).length, 1, f)
  assert.deepEqual(layoutProblems(['modules/jobs/other.module.ts', mod]).length, 1)
})

test('structure: import rules by layer', async () => {
  const { importProblems } = await load()
  const from = (x) => `import a from '${x}'\n`
  assert.deepEqual(importProblems('modules/a/domain/x.ts', from('./y')), [])
  for (const [file, spec] of [
    ['modules/a/domain/x.ts', '@nestjs/common'],
    ['modules/a/domain/x.ts', 'pg'],
    ['modules/a/domain/x.ts', 'typeorm'],
    ['modules/a/domain/x.ts', '../infrastructure/y'],
    ['modules/a/domain/x.ts', '../application/y'],
    ['modules/a/application/x.ts', 'typeorm'],
    ['modules/a/application/x.ts', '../presentation/y'],
    ['modules/a/application/x.ts', '../../../platform/config'],
    ['modules/a/domain/rules/x.rules.ts', 'typeorm'],
  ])
    assert.equal(importProblems(file, from(spec)).length, 1, file + ' ' + spec)
  // Entities carry mapping decorators, so typeorm is allowed there and only there.
  assert.deepEqual(importProblems('modules/a/domain/entities/x.entity.ts', from('typeorm')), [])
  assert.equal(importProblems('modules/a/domain/entities/x.entity.ts', from('@nestjs/common')).length, 1)
  // Application may import domain, and infrastructure may import typeorm.
  assert.deepEqual(importProblems('modules/a/application/x.ts', from('../domain/y')), [])
  assert.deepEqual(importProblems('modules/a/infrastructure/x.ts', from('typeorm')), [])
})

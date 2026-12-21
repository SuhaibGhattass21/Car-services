const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path')
const root = path.resolve(__dirname, '..', 'src')
const modules = fs
  .readdirSync(path.join(root, 'modules'), { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)

test('composition: every module folder with a module file is imported by AppModule', () => {
  const app = fs.readFileSync(path.join(root, 'app.module.ts'), 'utf8')
  const built = modules.filter((m) => fs.existsSync(path.join(root, 'modules', m, `${m}.module.ts`)))
  assert.ok(built.length >= 7)
  for (const m of built) {
    const cls = m[0].toUpperCase() + m.slice(1) + 'Module'
    assert.match(app, new RegExp(`\\b${cls}\\b[^\\n]*\\n`), `${cls} is not imported`)
    assert.ok(app.includes(`modules/${m}/${m}.module`), `${m}.module is not imported by path`)
  }
})

test('composition: main.ts only bootstraps, it declares no Nest module', () => {
  const main = fs.readFileSync(path.join(root, 'main.ts'), 'utf8')
  assert.doesNotMatch(main, /@Module\(/)
  assert.match(main, /export async function createApp/)
})

test('composition: createApp options can replace every runtime token', () => {
  const rt = fs.readFileSync(path.join(root, 'runtime.module.ts'), 'utf8')
  for (const t of ['STORAGE', 'CAPABILITIES', 'CODE_SENDER', 'INVITATION_SENDER', 'CAPABILITY_ISSUER'])
    assert.ok(rt.includes(`provide: ${t}`), `${t} is not provided`)
})

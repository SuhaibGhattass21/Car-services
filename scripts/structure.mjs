// Structure rules for src/modules. Pure functions, so tests can call them without the file system.
// A module that has <name>/<name>.module.ts is "restructured" and must follow the layout in
// docs/implementation/restructure.md. Other modules keep the older flat layers until their R1 task.
const norm = (f) => f.replace(/\\/g, '/')
const LAYOUT = [
  ['domain/entities', /\.entity\.ts$/],
  ['domain/enums', /\.enum\.ts$/],
  ['domain/value-objects', /\.vo\.ts$/],
  ['domain/rules', /\.rules\.ts$/],
  ['domain/errors', /\.errors\.ts$/],
  ['application/ports', /\.port\.ts$/],
  ['application/services', /\.service\.ts$/],
  ['application/dto', /\.dto\.ts$/],
  ['infrastructure/persistence', /\.repository\.ts$/],
  ['infrastructure/adapters', /\.adapter\.ts$/],
  ['presentation/controllers', /\.controller\.ts$/],
  ['presentation/mappers', /\.mapper\.ts$/],
  ['presentation/middleware', /\.middleware\.ts$/],
]
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*\./
/** Modules that opted in by having <module>.module.ts. Input: paths relative to src, with forward or back slashes. */
export function restructuredModules(files) {
  return new Set(
    files
      .map(norm)
      .map((f) => /^modules\/([^/]+)\/\1\.module\.ts$/.exec(f)?.[1])
      .filter(Boolean),
  )
}
/** Placement and naming problems for files of restructured modules. */
export function layoutProblems(files) {
  const list = files.map(norm)
  const done = restructuredModules(list)
  const out = []
  for (const f of list) {
    const m = /^modules\/([^/]+)\/(.+)$/.exec(f)
    if (!m || !done.has(m[1])) continue
    const rest = m[2]
    if (rest === m[1] + '.module.ts') continue
    const dir = rest.slice(0, rest.lastIndexOf('/')),
      name = rest.slice(rest.lastIndexOf('/') + 1)
    const slot = LAYOUT.find(([d]) => d === dir)
    if (!slot) out.push(`${f}: not in an allowed folder (${LAYOUT.map(([d]) => d).join(', ')})`)
    else if (!slot[1].test(name))
      out.push(`${f}: ${dir} files must end ${slot[1].source.replace(/\\/g, '')}`)
    else if (!KEBAB.test(name)) out.push(`${f}: file names are kebab-case`)
  }
  return out
}
/** Import rules by layer. typeorm is allowed only in domain/entities, as mapping decorators. */
export function importProblems(file, source) {
  const f = norm(file)
  const imports = [...source.matchAll(/from ['"]([^'"]+)['"]/g)].map((m) => m[1])
  const out = []
  const layer = /(?:^|\/)(domain|application|infrastructure|presentation)\//.exec(f)?.[1]
  const entity = /(?:^|\/)domain\/entities\/[^/]+\.entity\.ts$/.test(f)
  if (layer === 'domain' || layer === 'application') {
    for (const i of imports) {
      if (/^@nestjs/.test(i) || i === 'pg' || /(?:presentation|infrastructure|platform)\//.test(i))
        out.push(`${f}: ${layer} must not import ${i}`)
      else if (/^typeorm/.test(i) && !entity)
        out.push(`${f}: typeorm is allowed only in domain/entities`)
      else if (layer === 'domain' && /(?:^|\/)application\//.test(i))
        out.push(`${f}: domain must not import application (${i})`)
    }
  }
  return out
}

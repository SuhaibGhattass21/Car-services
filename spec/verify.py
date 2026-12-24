"""Run with Python 3.10+ and jsonschema 4.x. Static checks only."""
import re,json,csv
from pathlib import Path
from jsonschema import Draft202012Validator as V, FormatChecker
root=Path(__file__).resolve().parent
def rows(n):
 with (root/'reference'/(n+'.tsv')).open(encoding='utf8',newline='') as f:return list(csv.DictReader(f,delimiter='\t'))
def read(n):return (root/n).read_text(encoding='utf8')
api=json.loads(read('contracts/openapi.json'))
schemas=api['components']['schemas']
for n,s in schemas.items():V.check_schema(s)
refs=re.findall(r'"\$ref": "([^"]+)"',json.dumps(api))
assert all(r.startswith('#/components/schemas/') and r.split('/')[-1] in schemas for r in refs)
entities={x['entity'] for x in rows('entity-index')}
ddl=read('../src/database/migrations/0001_baseline.sql')
fields={(x['entity'],x['column']):x for x in rows('fields')}
actual={}
for table,body in re.findall(r'CREATE TABLE "(\w+)" \(\n(.*?)\n\);',ddl,re.S):
 for col in body.splitlines():
  if col.startswith('  "'):actual[table,col.split('"')[1]]=col
# Columns added by later migrations belong to the schema the contract describes.
for m in sorted((root.parent/'src'/'database'/'migrations').glob('0*.sql'))[1:]:
 for table,col,rest in re.findall(r'ALTER TABLE "?(\w+)"? ADD COLUMN "?(\w+)"? ([^;]+);',m.read_text(encoding='utf8')):
  actual[table,col]='  "'+col+'" '+rest
assert fields.keys()==actual.keys() and entities=={t for t,c in fields}
for key,f in fields.items():
 assert f['sql_type'] in actual[key]
 assert (f['nullable']=='YES')==(' NOT NULL' not in actual[key] and ' PRIMARY KEY' not in actual[key])
fk={(x['child'],x['column'],x['parent']) for x in rows('relationships')}
assert fk==set(re.findall(r'ALTER TABLE "(\w+)" ADD FOREIGN KEY \("(\w+)"\) REFERENCES "(\w+)"',ddl))
assert fk=={(t,c,f['parent_id']) for (t,c),f in fields.items() if f['parent_id']}
assert fk==set(re.findall(r'Ref: (\w+)\."(\w+)" [>\-] (\w+)\.id',read('diagrams/full-schema.dbml')))
for t,c,p in fk:assert (p,'id') in fields
for s in rows('transitions'):
 prop=schemas['Record_'+s['table']]['properties']
 domain=prop.get('state',prop.get('result'))['enum']
 assert {s['from'],s['to']}<=set(domain)
ops={r['operation_id']:r for r in rows('operations')}
links={r['operation_id']:r for r in rows('operation-links')}
assert ops.keys()==links.keys()
roles=set();seen={}
for p,d in api['paths'].items():
 for verb,o in d.items():
  n=o['operationId'];assert n not in seen
  seen[n]=o
  assert (verb.upper(),p,o['x-module'])==(ops[n]['verb'],ops[n]['path'],ops[n]['module'])
  assert links[n]['path']==p and links[n]['primary_record']==o['x-primary-record']
  assert all(t in entities or t=='by target_type' for t in [o['x-primary-record'],*o['x-related-records']])
  params={(x['in'],x['name']) for x in o['parameters']}
  assert len(params)==len(o['parameters'])
  assert set(re.findall(r'{(\w+)}',p))=={k for i,k in params if i=='path'}
  if verb!='get':assert ('header','Idempotency-Key') in params
  if verb!='get' and '{id}' in p and o['x-roles']!=['public']:assert ('header','If-Match') in params
  assert o['x-roles']==ops[n]['roles'].split(',')
  roles.update((n,r) for r in o['x-roles'])
assert seen.keys()==ops.keys()
assert roles=={(x['operation_id'],x['role']) for x in rows('role-matrix')}
examples=json.loads(read('contracts/examples.json'))
for j,e in enumerate(examples):
 op=seen[e['operation']];part=e['section']
 block=op['requestBody'] if part=='body' else op['responses']['200' if part=='result' else part]
 schema=block['content']['application/json']['schema']
 check=V(dict(schema,components=api['components']),format_checker=FormatChecker())
 errors=list(check.iter_errors(e['payload']))
 assert bool(errors)!=e['valid'],(j,e,errors)
diags={p.stem for p in (root/'diagrams').glob('*') if p.suffix in ('.dot','.mmd')}
for r in rows('traceability'):
 assert r['modules'] and r['diagrams'] and set(r['diagrams'].split(', '))<=diags
for name,items in [('Tables',entities),('Columns',fields),('Foreign keys',fk),('API operations',seen),('Role assignments',roles),('Schemas',schemas),('Local references',refs),('Payload examples',examples),('Diagram sources',diags),('Transitions',rows('transitions')),('BRD rule mappings',rows('traceability')),('Acceptance scenarios',rows('acceptance')),('Policy and design register',rows('deferred'))]:print(name,len(items))
print('Passed static cross-checks. No production software, network or PostgreSQL execution tested.')

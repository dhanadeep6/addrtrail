import {inspect,gates} from '../scripts/readiness.js'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'

test('release records are bound to a specific revision, file digest and review outcome',()=>{
  const revision='a'.repeat(40)
  const config={cert:'path',key:'path',audit:true,retentionDays:7,sources:{test:{}}}
  const file='package.json'
  const sha256=createHash('sha256').update(readFileSync(file)).digest('hex')
  const items=Object.fromEntries(gates.map(g=>[g,{reviewer:'fixture',revision,outcome:'pass',file,sha256}]))
  assert.ok(Object.values(inspect(config,items,revision)).every(Boolean))
  assert.equal(inspect(config,items,'b'.repeat(40)).securityReview,false)
  items.hardware.sha256='wrong'
  items.restore.outcome='fail'
  const checks=inspect(config,items,revision)
  assert.equal(checks.hardware,false)
  assert.equal(checks.restore,false)
  assert.equal(inspect({},null,revision).tls,false)
})

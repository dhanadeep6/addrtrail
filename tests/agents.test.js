import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,readFileSync,readdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'
import test from 'node:test'
test('agent provisioning stages isolated credentials without altering other feeds or live settings',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'agents-'))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  const cfg={sources:{a:{kind:'agent',token:'old'},b:{kind:'agent'},sw:{kind:'switch'}}}
  writeFileSync(join(cwd,'config.json'),JSON.stringify(cfg))
  const run=changes=>{
    writeFileSync(join(cwd,'plan.json'),JSON.stringify(changes))
    execFileSync(process.execPath,[resolve('scripts/agents.js'),'plan.json'],{cwd,stdio:'pipe'})
  }
  assert.throws(()=>run([{name:'sw',action:'revoke'}]))
  run([{name:'a',action:'rotate'},{name:'b',action:'revoke'},{name:'c',action:'enroll',site:'HQ'}])
  const dir=join(cwd,'private',readdirSync(join(cwd,'private'))[0])
  const {sources}=JSON.parse(readFileSync(join(dir,'config.json')))
  assert.equal(sources.a.token,readFileSync(join(dir,'a.token'),'utf8'))
  assert.notEqual(sources.a.token,sources.c.token)
  assert.equal(sources.b,undefined)
  assert.deepEqual(JSON.parse(readFileSync(join(cwd,'config.json'))),cfg)
})

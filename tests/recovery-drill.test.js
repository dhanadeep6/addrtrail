import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawn,execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {readFileSync,mkdirSync,mkdtempSync,writeFileSync,copyFileSync,rmSync} from 'node:fs'
import {checkpoint} from '../scripts/recovery.js'

test('a restored server retains the sampled address and handoff while the live server continues independently',async t=>{
  const root=mkdtempSync(join(tmpdir(),'addrtrail-drill-'))
  const previous=process.env.ADDRTRAIL_UPGRADE_CHECK==='1'
  const oldServer=join(root,'server.js')
  const children=[]
  t.after(async()=>{
    for(const child of children)if(child.exitCode===null&&!child.signalCode){
      const stopped=once(child,'exit')
      child.kill()
      await stopped
    }
    rmSync(root,{recursive:true,force:true})
  })
  if(previous){
    const archive=join(root,'previous.tar')
    execFileSync('git',['archive','--format=tar','--output='+archive,'7c9b26317b93616f1dc5c6d5bc00a7a736d08d81'])
    execFileSync('tar',['-xf','previous.tar'],{cwd:root})
    assert.equal(JSON.parse(readFileSync(join(root,'package.json'))).version,'0.9.0')
  }
  const viewer=randomUUID(),token=randomUUID()
  const config={port:0,viewer,sources:{laptop:{kind:'agent',site:'Test',token}}}
  async function launch(folder,backup,server=resolve('server.js')){
    const cwd=join(root,folder)
    mkdirSync(join(cwd,'data'),{recursive:true})
    if(backup)copyFileSync(backup,join(cwd,'data','watch.db'))
    writeFileSync(join(cwd,'config.json'),JSON.stringify(config))
    const child=spawn(process.execPath,[server],{cwd,stdio:['ignore','pipe','inherit']})
    children.push(child)
    const [message]=await once(child.stdout,'data',{signal:AbortSignal.timeout(15000)})
    const base=String(message).trim().split(' ').at(-1)
    assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/)
    return async(route,payload)=>{
      const response=await fetch(base+'/api/'+route,{method:payload?'POST':'GET',
        headers:{authorization:'Bearer '+(payload?token:viewer)},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)})
      assert.equal(response.status,200)
      return response.json()
    }
  }
  const source=await launch('primary',null,previous?oldServer:undefined)
  const sample=n=>({host:'laptop',user:'fixture',target:'192.0.2.1',rows:[{mac:'02000000000'+n,
    ip:'192.0.2.'+n,preferred:true,up:true,link:n===1?'Wi-Fi':'Ethernet'}]})
  await source('snapshot',sample(1))
  const before=await source('status')
  await source('snapshot',sample(2))
  const wired=await source('status')
  assert.equal(wired.transitions.length,1)
  const copy=await checkpoint(join(root,'primary','data','watch.db'),join(root,'copies'))
  await source('snapshot',sample(1))
  assert.equal((await source('status')).transitions.length,2)
  const recovered=await launch('recovered',copy)
  const result=await recovered('status')
  assert.equal(result.rows[0].ip,'192.0.2.2')
  assert.deepEqual(result.transitions,wired.transitions)
  const evidence=await recovered('trace?ip=192.0.2.1&site=Test&at='+before.time)
  assert.equal(evidence.gap,false)
  assert.equal(evidence.rows[0].link,'Wi-Fi')
  assert.deepEqual((await recovered('replay?at='+before.time)).rows,before.rows)
  if(previous){
    await recovered('snapshot',sample(1))
    assert.equal((await recovered('status')).transitions.length,2)
    const rollback=await launch('rollback',copy,oldServer)
    assert.deepEqual((await rollback('status')).transitions,wired.transitions)
    console.log('Verified v0.9.0 checkpoint upgrade, new writes and rollback to the preserved copy')
  }
})

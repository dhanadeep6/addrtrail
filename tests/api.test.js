import {spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

test('collector authentication, replacement, history and separation from viewer',async t=>{
  const cwd=mkdtempSync(join(tmpdir(),'watch-test-'))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  execFileSync(process.execPath,[resolve('configure.js'),'switch:floor','agent:FIN-014','wifi:branch:East'],{cwd})
  const cfg=JSON.parse(readFileSync(join(cwd,'config.json')))
  cfg.port=0
  const east='e'.repeat(48)
  cfg.siteReaders=[{token:east,sites:['East']}]
  writeFileSync(join(cwd,'config.json'),JSON.stringify(cfg))
  const child=spawn(process.execPath,[resolve('server.js')],{cwd})

  try{
    child.stderr.on('data',chunk=>process.stderr.write(chunk))
    const [message]=await once(child.stdout,'data',{signal:AbortSignal.timeout(5000)})
    cfg.port=Number(String(message).trim().split(':').pop())
    const call=(token,body)=>fetch('http://127.0.0.1:'+cfg.port+'/api/'+(body?'snapshot':'status'),{method:body?'POST':'GET',headers:{authorization:'Bearer '+token},body:JSON.stringify(body)})
    const ready=key=>fetch('http://127.0.0.1:'+cfg.port+'/api/ready',{headers:{authorization:'Bearer '+key}})
    assert.equal((await ready('invalid')).status,401)
    assert.equal((await ready(cfg.monitor)).status,503)
    const token=cfg.sources.floor.token
    assert.equal((await call(cfg.sources['FIN-014'].token,{host:'other',rows:[]})).status,403)
    assert.equal((await call(token)).status,401)
    assert.equal((await call(cfg.viewer,{rows:[]})).status,401)
    assert.equal((await call(token,{rows:[{}]})).status,400)
    assert.equal((await call(token,{rows:[{mac:'001122334455',ip:'10.0.0.7'}]})).status,200)
    assert.equal((await (await call(cfg.viewer)).json()).rows[0].state,'Observed')
    const at=(await (await call(cfg.viewer)).json()).time
    const trace=async(key,query)=>fetch('http://127.0.0.1:'+cfg.port+'/api/trace?ip=10.0.0.7&at='+query,{headers:{authorization:'Bearer '+key}})
    assert.equal((await trace(cfg.monitor,at)).status,401)
    assert.equal((await (await trace(cfg.viewer,at-500)).json()).gap,true)
    assert.equal((await (await trace(cfg.viewer,at+'&site=East')).json()).rows.length,0)
    assert.equal((await (await trace(cfg.viewer,at+'&vlan=20')).json()).rows.length,0)
    assert.equal((await (await trace(cfg.viewer,at)).json()).rows[0].state,'Observed')
    const replay=(key,time)=>fetch('http://127.0.0.1:'+cfg.port+'/api/replay?at='+time,{headers:{authorization:'Bearer '+key}})
    assert.equal((await replay(cfg.monitor,at)).status,401)
    assert.equal((await replay(cfg.viewer,at-500)).status,404)
    await call(token,{rows:[]})
    assert.equal((await (await replay(cfg.viewer,at)).json()).rows[0].ip,'10.0.0.7')
    const state=await (await call(cfg.viewer)).json()
    assert.equal(state.rows.length,0)
    assert.equal(state.events[0].state,'Removed')
    for(const i of [1,2]){
      const res=await call(cfg.sources['FIN-014'].token,{host:'FIN-014',target:'10.0.0.7',rows:[{mac:'02000000000'+i,ip:'10.0.0.'+i,preferred:true,up:true}]})
      assert.equal(res.status,200)
    }
    const history=(await (await call(cfg.viewer)).json()).transitions
    for(const route of ['metrics','api/catalog']){
      const get=key=>fetch('http://127.0.0.1:'+cfg.port+'/'+route,{headers:{authorization:'Bearer '+key}})
      assert.equal((await get(cfg.monitor)).status,401)
      const result=await get(cfg.viewer)
      assert.equal(result.status,200)
      if(route==='metrics')assert.match(await result.text(),/leasewatch_observed 1/)
      else assert.ok((await result.json()).length>=3)
    }
    const impact=key=>fetch('http://127.0.0.1:'+cfg.port+'/api/impact?without=agent',{headers:{authorization:'Bearer '+key}})
    assert.equal((await impact(cfg.monitor)).status,401)
    assert.equal((await (await impact(cfg.viewer)).json()).affected[0].lostRoute,true)
    assert.equal((await (await call(cfg.viewer)).json()).rows[0].preferred,true)
    assert.equal(history[0].from.ip,'10.0.0.1')
    assert.equal(history[0].to.ip,'10.0.0.2')
    const limited=await (await call(cfg.monitor)).json()
    assert.equal(limited.health.length,3)
    assert.equal(limited.rows.length+limited.events.length+limited.transitions.length,0)
    await call(cfg.sources.branch.token,{rows:[{ip:'10.0.0.2',mac:'123456789012'}]})
    assert.equal((await ready(cfg.monitor)).status,200)
    const overlap=await (await call(cfg.viewer)).json()
    const restricted=await (await call(east)).json()
    assert.equal(restricted.rows.length,1)
    assert.equal(restricted.health.length,1)
    assert.equal(restricted.transitions.length,0)
    assert.equal(restricted.rows[0].site,'East')
    assert.equal((await (await replay(east,at)).json()).rows.length,0)
    assert.equal((await (await trace(east,at)).json()).rows.length,0)
    assert.equal((await impact(east)).status,403)
    assert.equal((await ready(east)).status,403)
    assert.equal(overlap.rows.length,2)
    assert.ok(overlap.rows.every(r=>r.state==='Observed'))
    const lookup=await fetch('http://127.0.0.1:'+cfg.port+'/api/history?site=East&ip=10.0.0.2&at='+overlap.time,{headers:{authorization:'Bearer '+cfg.viewer}})
    assert.equal((await lookup.json()).changes[0].mac,'123456789012')
  } finally {
    if(child.exitCode===null){const done=once(child,'exit');child.kill();await done}
  }
})
test('local wizard rejects untrusted origins and duplicate names, then saves once',async t=>{
  const cwd=mkdtempSync(join(tmpdir(),'wizard-test-'))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  const child=spawn(process.execPath,[resolve('wizard.js')],{cwd})
  try{
    const [message]=await once(child.stdout,'data',{signal:AbortSignal.timeout(5000)})
    const url=new URL(String(message).trim().split(' ')[1])
    const save=(entries,origin=url.origin)=>fetch(url.origin+'/save',{method:'POST',headers:{origin,authorization:'Bearer '+url.hash.slice(1)},body:JSON.stringify(entries)})
    assert.equal((await fetch(url.origin)).status,200)
    assert.equal((await save(['agent:A'],'https://example.org')).status,403)
    assert.equal((await save(['agent:A','agent:a'])).status,400)
    assert.equal((await save(['agent:A:HQ','dhcp:West'])).status,200)
    const config=JSON.parse(readFileSync(join(cwd,'config.json')))
    assert.equal(config.sources.A.site,'HQ')
    assert.notEqual(config.viewer,config.sources.A.token)
  }finally{
    if(child.exitCode===null){const done=once(child,'exit');child.kill();await done}
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {build,normalize} from '../status.js'
import {sample} from '../sample.js'
const a={mac:'02:00:00:00:00:01',ip:'10.0.0.1'}
const b={mac:'020000000002',ip:'10.0.0.2'}
const source=(kind,...rows)=>normalize(kind,{host:'Laptop',user:'A',rows},100)
const lease=source('dhcp',a,b)
const agent=source('agent',{...a,up:false},{...b,up:true,preferred:true})
test('handoff retains DHCP and removes user from disconnected IP',()=>{
  const rows=build([lease,agent,source('switch',b)],105)
  assert.equal(rows[0].ip,b.ip)
  assert.equal(rows[0].preferred,true)
  assert.equal(rows[0].user,'A')
  assert.equal(rows[1].state,'Disconnected')
  assert.equal(rows[1].user,'')
  assert.equal(rows[1].leased,true)
})
test('stale agent has no influence',()=>assert.ok(build([lease,agent],191).every(r=>r.state==='Unconfirmed')))
test('stale controller observations expire independently of poll time',()=>assert.equal(build([lease,source('wifi',{...a,seen:1})],185)[0].state,'Unconfirmed'))
test('agent and controller disagree',()=>assert.equal(build([lease,agent,source('wifi',a)],100).find(r=>r.ip===a.ip).state,'Conflict'))
test('MAC alone cannot verify IP',()=>assert.equal(build([lease,source('switch',{mac:a.mac})],100)[0].state,'MAC only'))
test('unleased and conflicting IP observations',()=>{
  const rows=build([source('wifi',a),source('switch',{...b,ip:a.ip})],100)
  assert.ok(rows.length===2&&rows.every(r=>!r.leased&&r.state==='Conflict'))
})
test('invalid IP or timestamp rejected',()=>{
  assert.throws(()=>source('wifi',{...a,ip:'bad'}))
  assert.throws(()=>source('switch',{...a,seen:500}))
})
test('demo',()=>assert.equal(build(Object.values(sample(100)),100).length,12))
test('expired DHCP is labelled as historical',()=>assert.deepEqual(build([lease],401)[0].sources,['old']))
test('different reported users withheld',()=>{
  const r=build([agent,source('switch',{...b,user:'B'})],100)[0]
  assert.equal(r.state,'Conflict')
  assert.equal(r.user,'')
})
import {handoff} from '../status.js'
test('route transition requires same target and timely consecutive reports',()=>{
  const first=source('agent',{...a,up:true,preferred:true})
  assert.equal(handoff(first,agent).to.ip,b.ip)
  assert.equal(handoff(first,{...agent,target:'10.10.1.1'}),null)
  assert.equal(handoff(first,{...agent,at:191}),null)
  assert.equal(handoff(agent,agent),null)
})
test('two agents claiming one adapter withhold attribution',()=>{
  const rows=build([{...agent,name:'first'},{...agent,name:'second'}],100)
  assert.equal(rows[0].state,'Conflict')
  assert.equal(rows[0].owner,'')
  assert.equal(rows[0].preferred,false)
})
test('a different agent IP challenges an old controller assignment',()=>{
  const rows=build([agent,source('wifi',{...b,ip:'10.1.2.3'})],100)
  assert.equal(rows.find(r=>r.ip==='10.1.2.3').state,'Conflict')
})
test('linked adapters show source and age evidence',()=>{
  const rows=build([lease,{...agent,name:'machine'}],106)
  assert.ok(rows.every(r=>r.owner==='machine'&&r.reports.length===2))
})

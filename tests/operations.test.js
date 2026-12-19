import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {sample} from '../sample.js'
import {build,normalize} from '../status.js'
import {catalog} from '../catalog.js'
import {health,traffic,coverage,compare,findings,timeline,privateCase,dependencies,scenario,deviceKey,leaseAdvice,metricText} from '../public/ops.js'

function snapshot(before=false){
  const rows=build(Object.entries(sample(1000,before)).map(([name,r])=>({...r,name})),1000).map(r=>({...r,site:'HQ'}))
  return {rows,scopes:[],health:[{healthy:true}],time:1000,events:rows.map(r=>({...r,at:990})),transitions:[],activity:[]}
}
test('historical diff catches both sides of a handoff and ignores new timestamps',()=>{
  const first=snapshot(true),last=snapshot()
  assert.equal(compare(last,last).length,0)
  const delta=compare(first,last)
  assert.ok(delta.some(c=>c.after.ip==='10.20.4.102'&&c.fields.includes('preferred')))
  assert.ok(delta.some(c=>c.after.ip==='10.20.4.101'&&c.after.state==='Disconnected'))
})
test('path simulations deduplicate nested failures and distinguish other observed paths',()=>{
  const data=snapshot()
  const nodes=dependencies(data.rows)
  assert.ok(nodes.length>3)
  const all=scenario(data,nodes.map(n=>n.key))
  assert.equal(all.rows.length,6)
  const row=all.rows[0]
  data.rows.push({...row,ip:'192.0.2.44',path:['other']})
  assert.equal(scenario(data,nodes.map(n=>n.key)).alternate,1)
  assert.notEqual(deviceKey(row),deviceKey({...row,site:'other'}))
})
test('traffic deduplicates dual stack and discards conflicts',()=>{
  const row={...snapshot().rows[0],rxBps:4,txBps:1}
  assert.equal(traffic([row,{...row,ip:'2001:db8::1'}]).length,1)
  assert.equal(traffic([{...row,state:'Conflict'}]).length,0)
  for(const bad of [-1,Infinity,'unknown'])assert.throws(()=>normalize('switch',{rows:[{mac:'020000000001',rxBps:bad}]},100))
})
test('invalid floor pin and partial evidence cannot create a false location',()=>{
  const mac='020000000001'
  assert.throws(()=>normalize('wifi',{rows:[{mac,floor:'Test',x:101,y:50}]},100))
  const rows=build([normalize('dhcp',{rows:[{mac,ip:'192.0.2.1'}]},100),normalize('switch',{rows:[{mac,x:10,y:20,floor:'F'}]},100)],100)
  assert.equal(rows[0].floor,'')
})
test('score ignores missing dimensions and timeline merges multiple sources',()=>{
  const data=snapshot()
  assert.equal(health({rows:[],scopes:[],health:[]}).score,null)
  assert.equal(coverage(data.rows).observed,9)
  assert.equal(health(data).score,92)
  data.transitions=[1,2,3].map(n=>({at:1000-n,site:'HQ',owner:'A',from:{ip:'1'},to:{ip:'2'}}))
  assert.equal(timeline(data)[0].kind,'Route change')
  assert.ok(findings(data).some(r=>r.code==='flap'))
})
test('private export never copies free text or direct identifiers',()=>{
  const data=snapshot()
  data.activity.push({at:999,owner:'secret',kind:'secret',from:'secret',to:'secret'})
  for(const report of [JSON.stringify(privateCase(data)),metricText(data)]){
    assert.doesNotMatch(report,/secret|Rahul|10\.20|HQ|Fin-014|0200000|2001:db8/)
  }
})
test('CSV exports mask source data by default and escape formulas in raw mode',async()=>{
  let output
  const rows=[{site:'private',host:'=private',user:'private',mac:'private',ip:'private'}]
  const ctx={Blob,URL:{createObjectURL:b=>{output=b;return ''}},document:{createElement:()=>({click(){}})},setTimeout(){},data:{time:0},$:()=>({checked:true})}
  runInNewContext(readFileSync('public/explore.js','utf8'),ctx)
  ctx.downloadCSV(rows,0)
  assert.doesNotMatch(await output.text(),/private/)
  ctx.$=()=>({checked:false})
  ctx.downloadCSV(rows,0)
  assert.match(await output.text(),/'=private/)
})
test('lease guidance requires usage history and positive growth',()=>{
  const s={fresh:true,leaseHours:48,used:92,free:8,rate:4,fit:1,samples:9}
  assert.match(leaseAdvice(s),/24 h/)
  assert.match(leaseAdvice({...s,fresh:false}),/Collect/)
  assert.match(leaseAdvice({...s,rate:0}),/Review/)
})
test('catalog entries map included synthetic fixtures',()=>{
  const list=catalog()
  assert.equal(new Set(list.map(e=>e.file)).size,list.length)
  assert.ok(list.every(e=>e.example.mac.length===12))
})

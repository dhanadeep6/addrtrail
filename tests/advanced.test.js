import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {archive} from '../archive.js'
import {normalize,build} from '../status.js'
import {sample} from '../sample.js'
import {mapPage,pull} from '../plugins/adapter.js'
import manifest from '../plugins/wireless.json' with {type:'json'}
import fixture from '../plugins/example.json' with {type:'json'}

test('archive cadence, outages and bounded retention',()=>{
  const db=new DatabaseSync(':memory:')
  const frames=archive(db,2)
  for(const time of [100,105,160,300])frames.save({time,rows:[time],health:[],scopes:[]})
  assert.equal(frames.range().count,2)
  assert.equal(frames.read(159),null)
  assert.deepEqual(frames.read(180).rows,[160])
  assert.equal(frames.read(251),null)
  assert.equal(frames.read(300).time,300)
  db.close()
})
test('demo replay distinguishes previous Wi-Fi from corroborated Ethernet',()=>{
  const preferred=before=>build(Object.values(sample(200,before)),200).find(r=>r.preferred&&r.host==='Fin-014')
  assert.equal(preferred(true).link,'Wi-Fi')
  assert.equal(preferred(false).link,'Ethernet')
  assert.equal(preferred(false).confidence,'Corroborated')
})
test('bad scope counts fail closed',()=>{
  assert.throws(()=>normalize('dhcp',{rows:[],scopes:[{id:'10.0.0.0',used:-1,free:1}]},100))
})
test('plugin validates schema and removes disconnected clients',()=>{
  assert.equal(mapPage(manifest,fixture,100).rows.length,1)
  assert.throws(()=>mapPage({...manifest,filters:{missing:true}},fixture,100))
  assert.throws(()=>mapPage({...manifest,path:'bad'},fixture,100))
})
test('plugin joins pages and rejects cross-origin or circular continuation URLs',async()=>{
  const response=next=>new Response(JSON.stringify({...fixture,paging:{next}}))
  const server='https://example.org/start'
  const records=await pull(manifest,server,'fake',async url=>response(url.pathname==='/start'?'/two':null))
  assert.equal(records.rows.length,2)
  for(const next of [server,'https://other.example.org/']){
    let calls=0
    await assert.rejects(pull(manifest,server,'fake',async()=>{calls++;return response(next)}))
    assert.equal(calls,1)
  }
})

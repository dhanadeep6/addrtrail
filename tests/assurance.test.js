import {relay} from '../alerts.js'
import {explain} from '../assistant.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {directory,baseline,drift,operations} from '../assurance.js'
import {destinations,deliver} from '../scripts/delivery.js'
import {checkpoint} from '../scripts/recovery.js'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

test('directory rejects short aliases and never resolves conflicting or disputed identities',()=>{
  assert.throws(()=>directory([{id:'1',aliases:['alex']}]))
  const enrich=directory([{id:'1',aliases:['HQ\\alex','a@example.org']},{id:'2',aliases:['a@example.org']}])
  for(const [user,state,result] of [['hq\\ALEX','Observed','1'],['a@example.org','Observed','Ambiguous'],['HQ\\alex','Conflict',undefined],['alex','Observed',undefined]]){
    const row={user,state}
    enrich(row)
    assert.equal(row.directoryId,result)
  }
})

test('baseline excludes credentials and distinguishes missing, changed and added sources',()=>{
  const saved=baseline({a:{kind:'switch',token:'secret',vlan:1},b:{kind:'wifi'}})
  assert.ok(!JSON.stringify(saved).includes('secret'))
  const changes=drift(saved,{a:{kind:'switch',vlan:2},c:{kind:'agent'}})
  assert.deepEqual(changes.map(d=>d.change),['Modified','Removed','Added'])
  assert.deepEqual(changes[0].fields,['vlan'])
})

function setup(path=':memory:'){
  const db=new DatabaseSync(path)
  for(const table of ['frames','events','usage','bindings','changes'])db.exec('CREATE TABLE '+table+'(at INTEGER,payload TEXT)')
  for(const table of ['transitions','snapshots'])db.exec('CREATE TABLE '+table+'(payload TEXT)')
  return db
}
test('incidents capture first evidence, persist across restart, rearm on recovery and expire',()=>{
  const db=setup()
  assert.throws(()=>operations(db,0))
  const ops=operations(db,1)
  const data={time:1,health:[{name:'feed',kind:'wifi',healthy:false}],rows:[{state:'Conflict',ip:'192.0.2.1',reports:[]}],scopes:[{fresh:true,used:90,free:10}]}
  assert.equal(ops.capture(data).length,3)
  const restart=operations(db,1)
  assert.equal(restart.capture(data).length,3)
  restart.capture({rows:[],health:[],scopes:[],time:2})
  assert.equal(restart.capture({...data,time:3}).length,6)
  const cache=new Map([['feed',{at:3}]])
  db.exec("INSERT INTO snapshots VALUES ('{\"at\":3}'); INSERT INTO frames VALUES(4,'sample')")
  restart.purge(86404,cache,new Map())
  assert.equal(cache.size,0)
  for(const table of ['snapshots','cases','incidents','frames'])assert.equal(db.prepare('SELECT count(*) AS n FROM '+table).get().n,table==='frames'?1:0)
  db.close()
})

test('secondary receives independent credentials when primary fails',async()=>{
  const cfg={server:'https://one.example',secondary:'https://two.example'}
  const job={sourceEnv:'A',secondaryEnv:'B'}
  assert.throws(()=>destinations(cfg,job,{A:'one',B:'one'},new Set()))
  const targets=destinations(cfg,job,{A:'one',B:'two'},new Set())
  const calls=[]
  const result=await deliver(targets,{rows:[{}]},async(url,options)=>{
    calls.push([url.hostname,options.headers.authorization])
    if(url.hostname==='one.example')throw Error()
    return Response.json({accepted:1})
  })
  assert.deepEqual(result,[false,true])
  assert.deepEqual(calls,[['one.example','Bearer one'],['two.example','Bearer two']])
})

test('staged recovery creates an independent database and rejects invalid archives',async t=>{
  const root=mkdtempSync(join(tmpdir(),'watch-dr-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const path=join(root,'test.db'),db=setup(path)
  try{
    db.exec("INSERT INTO events VALUES(1,'{}')")
    const restored=await checkpoint(path,root)
    const copy=new DatabaseSync(restored,{readOnly:true})
    assert.equal(copy.prepare('SELECT at FROM events').get().at,1)
    copy.close()
    db.exec("INSERT INTO frames VALUES(1,'bad')")
    await assert.rejects(checkpoint(path,root))
  }finally{db.close()}
})

test('handoff answers require a same-site enrolled device and fresh lease, without model speculation',async()=>{
  const wifi={site:'HQ',owner:'agent',link:'Wi-Fi',state:'Disconnected',leased:true,sources:['dhcp']}
  const lan={site:'HQ',owner:'agent',link:'Ethernet',state:'Observed',preferred:true}
  const ask=rows=>explain('test','Why is Wi-Fi still in DHCP after Ethernet?',{rows},()=>assert.fail('model invoked'))
  assert.match(await ask([wifi,lan]),/1 enrolled/)
  assert.match(await ask([wifi,{...lan,site:'Branch'}]),/0 enrolled/)
  assert.match(await ask([{...wifi,sources:['old']},lan]),/0 enrolled/)
})

test('a burst of repeated incidents queues one redacted reference and re-arms on recovery',async()=>{
  const db=setup()
  const deliveries=[]
  const q=relay(db,[{name:'test',type:'json',urlEnv:'HOOK'}],{HOOK:'https://receiver.example'},async(url,opts)=>{
    deliveries.push(JSON.parse(opts.body))
    return new Response()
  })
  const data={time:10,health:[{site:'Branch',name:'Private',kind:'wifi',healthy:false}],rows:[],scopes:[]}
  const ops=operations(db,1,q)
  const first=ops.capture(data)[0]
  operations(db,1,q).capture(data)
  assert.equal(q.stats().queued,1)
  await q.drain(10)
  assert.deepEqual(deliveries,[{id:first.reference,source:'addrtrail',kind:'Feed unavailable',at:10}])
  ops.capture({...data,time:11,health:[]})
  const second=ops.capture({...data,time:12})[0]
  assert.notEqual(first.reference,second.reference)
  assert.equal(q.stats().queued,1)
  db.close()
})

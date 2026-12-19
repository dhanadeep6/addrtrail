import {changesInUsage} from '../insights.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {normalize,build} from '../status.js'
import {changes,trends,forecast,vendorHint,classify,canonical} from '../insights.js'
import {reader,validateReaders} from '../access.js'
import {explain} from '../assistant.js'
const nic={mac:'021122334455',ip:'10.1.2.3',up:true}
function feed(kind,rows,time=100){return normalize(kind,{rows,host:'LAB01',user:'A'},time)}
test('dual stack and equivalent IPv6 notation match only the correct family',()=>{
  const six={...nic,ip:'2001:0db8:0000::A'}
  const rows=build([feed('agent',[nic,six]),feed('wifi',[{...six,ip:'2001:db8::a'}])],100)
  assert.equal(rows.length,2)
  assert.equal(rows.find(r=>r.family==='IPv6').confidence,'Corroborated')
  assert.equal(rows.find(r=>r.family==='IPv4').confidence,'Single feed')
  assert.throws(()=>canonical('fe80::1%9'))
})
test('different VLANs and VRFs permit duplicate IPs, untagged evidence stays separate',()=>{
  const inputs=[{vlan:20,vrf:'A'},{vlan:20,vrf:'B'},{vlan:30,vrf:'B'},{}]
  const rows=build([feed('switch',inputs.map((v,i)=>({...nic,...v,mac:'02000000000'+i})))],100)
  assert.equal(rows.length,4)
  assert.ok(rows.every(r=>r.state==='Observed'))
  assert.throws(()=>feed('wifi',[{...nic,vlan:4095}]))
})
test('a MAC-less VPN remains distinct from the physical interface',()=>{
  const rows=build([feed('agent',[nic,{ip:'10.0.1.2',category:'VPN',adapterId:'tunnel-1',up:true}])],100)
  assert.equal(rows.length,2)
  assert.ok(rows.every(r=>r.owner==='LAB01'))
  assert.equal(rows.find(r=>!r.mac).deviceType,'VPN')
  assert.throws(()=>feed('wifi',[{ip:'10.0.1.2',adapterId:'tunnel-1'}]))
})
test('USB moves and Wi-Fi rotations require trusted agent records and stay inside sites',()=>{
  const db=new DatabaseSync(':memory:'),log=changes(db)
  const usb={...nic,category:'USB Ethernet'}
  const wifi={...nic,link:'Wi-Fi',adapterId:'wifi'}
  log.track('HQ','A',feed('agent',[usb,wifi]))
  log.track('Branch','B',feed('agent',[usb]))
  assert.equal(log.list(100).length,0)
  log.track('HQ','A',feed('agent',[{...wifi,mac:'020000000001'}],102))
  log.track('HQ','B',feed('agent',[usb],103))
  assert.deepEqual(log.list(103).map(r=>r.kind),['USB adapter moved','Wi-Fi MAC changed'])
  assert.equal(log.list(101).length,0)
  db.close()
})
test('capacity estimates require stable history and stop on gaps, saturation or stale data',()=>{
  const db=new DatabaseSync(':memory:'),usage=trends(db)
  const scope={id:'10.0.0.0',used:94,free:6,fresh:true,source:'D',site:'A'}
  const points=Array.from({length:7},(_,i)=>({at:3600+i*600,used:88+i,free:12-i}))
  for(const p of points)usage.save('A','D',{at:p.at,scopes:[{...scope,...p}]})
  assert.equal(usage.predict(scope,7200).hours,1)
  assert.equal(usage.predict({...scope,site:'B'},7200).outlook,'Learning')
  assert.equal(forecast(points,{...scope,fresh:false}).outlook,'Stale')
  assert.equal(forecast([...points,{...scope,at:10000}],scope).outlook,'Learning')
  assert.equal(forecast(points,{...scope,free:0}).outlook,'Full')
  db.close()
})
test('vendor and device suggestions expose unknowns',()=>{
  assert.equal(vendorHint('Meraki MR').vendor,'Cisco Meraki')
  assert.equal(vendorHint('unspecified').vendor,'Unknown')
  assert.equal(classify({host:'Camera-21'}),'Possible IoT')
  assert.equal(classify({host:'Printer-17'}),'Possible printer')
})
test('certificate reader mode has no shared-token fallback',()=>{
  const fp=Array(32).fill('AB').join(':')
  const config={cert:'c',key:'k',clientCA:'ca',readers:{[fp]:'viewer'},viewer:'fake'}
  validateReaders(config)
  const req={headers:{authorization:'Bearer fake'},socket:{authorized:false,getPeerCertificate:()=>({fingerprint256:fp})}}
  assert.equal(reader(req,config),'')
  req.socket.authorized=true
  assert.equal(reader(req,config),'viewer')
  assert.throws(()=>validateReaders({...config,readers:{abc:'viewer'}}))
})
test('model size gate rejects unknown and oversized models before chat; sends aggregate-only data',async()=>{
  const report={rows:[{ip:'10.0.0.1',user:'secret-user'}],health:[],scopes:[],transitions:[]}
  for(const size of [null,31000000000,8000000000]){
    let sent=false
    const request=async(url,options)=>{
      if(url.endsWith('/show'))return Response.json({model_info:{'general.parameter_count':size}})
      sent=true
      assert.doesNotMatch(options.body,/secret-user|10\.0\.0\.1/)
      return Response.json({message:{content:'ok'}})
    }
    const result=explain('test','summary',report,request)
    if(size===8000000000)assert.equal(await result,'ok')
    else await assert.rejects(result)
    assert.equal(sent,size===8000000000)
  }
})

test('usage anomalies require stable capacity, fresh samples and continuous minute data',()=>{
  const points=Array.from({length:12},(_,i)=>({at:i*60,used:i===11?70:50,free:i===11?30:50}))
  const current={...points.at(-1),fresh:true}
  assert.equal(changesInUsage(points,current).anomaly,'Above trend')
  assert.equal(changesInUsage(points,{...current,fresh:false}).anomaly,undefined)
  points[8].at-=2000
  assert.equal(changesInUsage(points,current).anomaly,undefined)
  points[8].at=480
  points[8].free=30
  assert.equal(changesInUsage(points,current).anomaly,undefined)
})

test('triage accepts only rankings of known issues and never prints model-supplied findings',async()=>{
  const report={rows:[{state:'Conflict',ip:'192.0.2.10'}],health:[{healthy:false}],scopes:[],transitions:[]}
  for(const order of [['conflict','stale'],['unverified claim','stale']]){
    const response=await explain('local','triage',report,async(url,options)=>{
      assert.doesNotMatch(options.body,/192.0.2.10/)
      return Response.json(url.endsWith('show')?{model_info:{'general.parameter_count':1000000000}}:{message:{content:JSON.stringify({order})}})
    })
    assert.match(response,order[0]==='conflict'?/^Model priority .*1. Conflicting/:/^Default priority .*1. Late/)
    assert.doesNotMatch(response,/unverified claim/)
  }
})

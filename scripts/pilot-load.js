import {spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {statSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'

// A fixed local workload with simulated leases. No external URL or credentials.
const seconds=Number(process.argv[2]||0),readers=Number(process.argv[3]||2)
if(!Number.isInteger(seconds)||seconds<0||seconds>604800||!Number.isInteger(readers)||readers<1||readers>16)throw Error('Specify 0–604800 seconds and 1–16 readers')
const cwd=mkdtempSync(join(tmpdir(),'addrtrail-pilot-'))
const paced=process.argv.includes('--paced')
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
let server
try{
  execFileSync(process.execPath,[resolve('configure.js'),'dhcp:HQ','switch:SW'],{cwd})
  const config=JSON.parse(readFileSync(join(cwd,'config.json')))
  config.port=0
  writeFileSync(join(cwd,'config.json'),JSON.stringify(config))
  server=spawn(process.execPath,[resolve('server.js')],{cwd})
  const [line]=await once(server.stdout,'data',{signal:AbortSignal.timeout(10000)})
  const base=String(line).trim().split(' ').at(-1)
  assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/)
  const rows=Array.from({length:10000},(_,i)=>({ip:'10.0.'+Math.floor(i/250)+'.'+(i%250+1),mac:'02'+i.toString(16).padStart(10,'0'),host:'demo-'+i,vlan:30}))
  async function call(path,token,body){
    const start=performance.now()
    const res=await fetch(base+path,{method:body?'POST':'GET',headers:{authorization:'Bearer '+token},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(30000)})
    assert.equal(res.status,200)
    const result=await res.json()
    console.log(path,Math.round(performance.now()-start),'ms')
    return result
  }
  for(const src of Object.values(config.sources))assert.equal((await call('/api/snapshot',src.token,{rows})).accepted,10000)
  const report=await call('/api/status',config.viewer)
  assert.equal(report.rows.length,10000)
  assert.ok(report.rows.every(r=>r.state==='Observed'&&r.leased))
  await call('/api/status',config.viewer)
  const replay=await call('/api/replay?at='+report.time,config.viewer)
  assert.equal(replay.rows.length,10000)
  if(seconds){
    const end=performance.now()+seconds*1000
    let checkpoint=0
    let requests=0,writes=0,maxms=0,next=performance.now()+60000
    const bins=new Map()
    function summary(complete){
      const percentile=p=>{
        let count=0
        for(const value of [...bins.keys()].sort((a,b)=>a-b)){
          count+=bins.get(value)
          if(count>=p*requests)return value
        }
      }
      const elapsed=Math.floor(seconds+(performance.now()-end)/1000)
      const stats={complete,seconds,elapsed,started:new Date(Date.now()-elapsed*1000).toISOString(),paced,
        readers,requests,writes,p50ms:percentile(.5),p95ms:percentile(.95),maxms,
        databaseBytes:statSync(join(cwd,'data','watch.db')).size}
      if(process.platform==='linux'){
        const proc=readFileSync('/proc/'+server.pid+'/status','utf8')
        stats.serverRSSKiB=Number(proc.match(/VmRSS:\s+(\d+)/)?.[1])
        stats.serverPeakKiB=Number(proc.match(/VmHWM:\s+(\d+)/)?.[1])
      }
      console.log(JSON.stringify(stats))
      for(const hours of [72,168])if(elapsed>=hours*3600&&checkpoint<hours){
        console.log(JSON.stringify({...stats,checkpointHours:hours}))
        checkpoint=hours
      }
    }
    async function worker(index){
      while(performance.now()<end){
        const start=performance.now()
        if(index===0){
          for(const src of Object.values(config.sources)){
            const res=await fetch(base+'/api/snapshot',{method:'POST',headers:{authorization:'Bearer '+src.token},body:JSON.stringify({rows}),signal:AbortSignal.timeout(60000)})
            assert.equal(res.status,200)
            assert.equal((await res.json()).accepted,rows.length)
            writes++
          }
          await sleep(Math.min(paced?30000:3000,Math.max(0,end-performance.now())))
        }else{
          const res=await fetch(base+'/api/status',{headers:{authorization:'Bearer '+config.viewer},signal:AbortSignal.timeout(60000)})
          assert.equal(res.status,200)
          const data=await res.json()
          assert.equal(data.rows.length,rows.length)
          assert.ok(data.rows.every(r=>r.state==='Observed'&&r.leased))
          const ms=Math.round(performance.now()-start)
          requests++
          maxms=Math.max(ms,maxms)
          bins.set(ms,1+(bins.get(ms)||0))
          if(performance.now()>=next){summary(false);next=performance.now()+60000}
          if(paced)await sleep(Math.min(15000,Math.max(0,end-performance.now())))
        }
      }
    }
    await Promise.all(Array.from({length:readers+1},(_,i)=>worker(i)))
    summary(true)
  }
  console.log('Validated 10,000 synthetic lease and switch pairs with SQLite and local HTTP.')
}finally{
  if(server&&server.exitCode===null){const done=once(server,'exit');server.kill();await done}
  rmSync(cwd,{recursive:true,force:true})
}

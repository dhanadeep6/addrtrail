import {randomUUID} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {shared} from './shared.js'

const project='addrtrail-ha-'+randomUUID()
const run=promisify(execFile)
const env={...process.env,LAB_PASS:randomUUID(),LAB_REPL:randomUUID()}
process.env.LAB_PASS=env.LAB_PASS
async function compose(...args){
  const result=await run('docker',['compose','-f','labs/ha/compose.yaml','-p',project,...args],{env,timeout:120000})
  return result.stdout.trim()
}
const nodes=['db1','db2','db3']
const sql=(name,query)=>compose('exec','-T',name,'psql','-U','postgres','-AtX','-v','ON_ERROR_STOP=1','-c',query)
async function eventually(check,label){
  for(let n=0;n<60;n++){
    try{const value=await check();if(value)return value}catch{}
    await wait(1500)
  }
  throw Error('Timed out waiting for '+label)
}
async function writer(candidates){
  const states=await Promise.all(candidates.map(n=>sql(n,'select pg_is_in_recovery()')))
  if(states.filter(v=>v==='f').length===1&&states.every(v=>['t','f'].includes(v)))return candidates[states.indexOf('f')]
}
const source={edge:{kind:'switch'}}
const sample=ip=>({at:Math.floor(Date.now()/1000),kind:'switch',rows:[{ip,mac:'020000000001'}]})
let store,reader
try{
  await compose('up','-d')
  const port=Number((await compose('port','router','5432')).split(':').at(-1))
  const options={cluster:'trial',host:'127.0.0.1',port,database:'postgres',user:'postgres',passwordEnv:'LAB_PASS',localPlaintext:true}
  const first=await eventually(()=>writer(nodes),'one writer and two replicas')
  console.log('Initial writer',first)
  await wait(2500)
  store=await shared(options,source,()=>{})
  await store.publish('edge',sample('192.0.2.5'))
  const peers=nodes.filter(n=>n!==first)
  const query="select payload->'rows'->0->>'ip' from addrtrail_live where source='edge'"
  await eventually(async()=>(await Promise.all(peers.map(n=>sql(n,query)))).every(ip=>ip==='192.0.2.5'),'replication')
  const started=performance.now()
  // Stop only this lab's writer. Patroni must elect its successor without pg_promote calls from the test.
  await compose('kill','-s','SIGKILL',first)
  const next=await eventually(()=>writer(peers),'automatic election')
  assert.notEqual(first,next)
  await eventually(async()=>{await store.sync();return store.healthy()},'router recovery')
  await store.publish('edge',sample('192.0.2.6'))
  const elapsedMs=Math.round(performance.now()-started)
  assert.equal(await sql(next,query),'192.0.2.6')
  let ip
  reader=await shared(options,source,(_id,_settings,value)=>{ip=value.rows[0].ip})
  assert.equal(ip,'192.0.2.6')
  await compose('start',first)
  await eventually(async()=>await writer(nodes)===next&&await sql(first,query)==='192.0.2.6','old writer rejoining read-only')
  console.log(JSON.stringify({first,next,elapsedMs,replicas:2,oldWriterReadOnly:true}))
}catch(e){
  for(const name of ['db1','db2','router']){
    const lines=await compose('logs','--tail','6',name).catch(()=>name+' unavailable')
    console.error(lines.replaceAll(env.LAB_PASS,'***').replaceAll(env.LAB_REPL,'***'))
  }
  throw e
}finally{
  await Promise.allSettled([store?.close(),reader?.close()])
  await compose('down','-v','--timeout','5')
}

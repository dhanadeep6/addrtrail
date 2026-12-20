// Only containers created by this process are managed. Never use deployment settings.
import {randomUUID} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {shared} from './shared.js'

const run=promisify(execFile)
const network='addrtrail-drill-'+randomUUID()
const image='postgres:17-alpine'
const secret=randomUUID()
const env={...process.env,POSTGRES_PASSWORD:secret,PGPASSWORD:secret}
process.env.ADDRTRAIL_TRIAL_PASSWORD=secret
const ids=[]
async function docker(...args){
  return (await run('docker',args,{env,timeout:120000})).stdout.trim()
}
async function eventually(check,description){
  for(let i=0;i<90;i++){
    try{if(await check())return}catch{}
    await wait(500)
  }
  throw Error('Timeout waiting for '+description)
}
async function start(alias,...args){
  const id=await docker('run','-d','--network',network,'--network-alias',alias,'--tmpfs',
    '/var/lib/postgresql/data:rw,mode=1777','-p','127.0.0.1::5432','-e','POSTGRES_PASSWORD','-e','PGPASSWORD',
    '-e','PGDATA=/var/lib/postgresql/data/instance',...args)
  assert.match(id,/^[a-f0-9]{64}$/)
  ids.push(id)
  const port=Number((await docker('port',id,'5432/tcp')).split(':').at(-1))
  assert.ok(port>0)
  return {id,port}
}
const sql=(node,query)=>docker('exec',node.id,'psql','-h','127.0.0.1','-U','postgres','-AtX','-v','ON_ERROR_STOP=1','-c',query)
const sources={laptop:{kind:'agent',site:'lab'}}
const sample=wireless=>({kind:'agent',at:Math.floor(Date.now()/1000),target:'192.0.2.1',rows:[{
  link:wireless?'Wi-Fi':'Ethernet',ip:wireless?'192.0.2.11':'192.0.2.12',mac:wireless?'020000000011':'020000000012',preferred:true,up:true}]})
let active,restarted
await docker('network','create',network)
try{
  const primary=await start('writer',image)
  await eventually(async()=>await sql(primary,'SELECT pg_is_in_recovery()')==='f','primary')
  await docker('exec',primary.id,'sh','-ec','echo "host replication postgres samenet scram-sha-256" >> "$PGDATA/pg_hba.conf"')
  assert.equal(await sql(primary,'SELECT pg_reload_conf()'),'t')
  const standby=await start('replica','--user','postgres',image,'sh','-ec',
    'pg_basebackup -h writer -U postgres -D "$PGDATA" -X stream -R -w -c fast && exec postgres -D "$PGDATA"')
  await eventually(async()=>await sql(standby,'SELECT pg_is_in_recovery()')==='t','standby')
  const options={host:'127.0.0.1',port:primary.port,alternates:[{host:'127.0.0.1',port:standby.port}],
    user:'postgres',database:'postgres',cluster:'lab',passwordEnv:'ADDRTRAIL_TRIAL_PASSWORD',localPlaintext:true}
  active=await shared(options,sources,()=>{})
  await active.publish('laptop',sample(true))
  await eventually(async()=>await sql(standby,"SELECT payload->'rows'->0->>'link' FROM addrtrail_live WHERE source='laptop'")==='Wi-Fi','replay on replica')
  const startTime=performance.now()
  await docker('stop','--time','10',primary.id)
  assert.equal(await docker('inspect','--format','{{.State.Running}}',primary.id),'false')
  await eventually(async()=>{await active.sync().catch(()=>{});return !active.healthy()},'unavailable writer')
  assert.equal(await sql(standby,'SELECT pg_promote(true,30)'),'t')
  await eventually(async()=>{await active.sync();return active.healthy()&&active.status().endpoint===2},'writable promoted replica')
  await active.publish('laptop',sample(false))
  let evidence
  restarted=await shared(options,sources,(id,source,snapshot,moves)=>{evidence={snapshot,moves}})
  assert.equal(evidence.snapshot.rows[0].link,'Ethernet')
  assert.deepEqual(evidence.moves.map(m=>[m.from.ip,m.to.ip]),[['192.0.2.11','192.0.2.12']])
  console.log(JSON.stringify({replicated:true,primaryStopped:true,promoted:true,handoffs:evidence.moves.length,elapsedMs:Math.round(performance.now()-startTime)}))
}finally{
  await Promise.allSettled([active?.close(),restarted?.close()])
  for(const id of ids.reverse())await docker('rm','-f','-v',id)
  await docker('network','rm',network)
}

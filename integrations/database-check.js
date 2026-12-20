import pg from 'pg'
import net from 'node:net'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {shared} from './shared.js'

const connections=new Set()
const proxy=net.createServer(client=>{
  const upstream=net.connect(15483,'127.0.0.1')
  connections.add(client)
  client.on('close',()=>{connections.delete(client);upstream.destroy()})
  upstream.on('close',()=>client.destroy())
  client.on('error',()=>client.destroy())
  upstream.on('error',()=>upstream.destroy())
  client.pipe(upstream).pipe(client)
})
proxy.listen(0,'127.0.0.1')
await once(proxy,'listening')
const cluster=randomUUID()
const primary={host:'127.0.0.1',port:proxy.address().port,database:'postgres',user:'postgres',
  passwordEnv:'TRIAL_PASSWORD',cluster,localPlaintext:true,alternates:[{host:'127.0.0.1',port:15483}]}
const sources={office:{kind:'switch'}}
const snapshot={kind:'switch',at:Math.floor(Date.now()/1000),rows:[]}
let store,reader
try{
  store=await shared(primary,sources,()=>{})
  await store.publish('office',snapshot)
  assert.equal(store.status().endpoint,1)
  proxy.close()
  for(const socket of connections)socket.destroy()
  await new Promise(resolve=>setTimeout(resolve,150))
  await store.sync()
  assert.equal(store.status().endpoint,2)
  assert.equal(store.status().failovers,1)
  await store.publish('office',{...snapshot,at:snapshot.at+1})
  let observed
  reader=await shared(primary,sources,(id,source,row)=>{observed=row.at})
  assert.equal(observed,snapshot.at+1)
  const lab=new pg.Client({host:'127.0.0.1',port:15483,user:'postgres',database:'postgres',password:process.env.TRIAL_PASSWORD})
  await lab.connect()
  try{
    const change=revision=>lab.query("UPDATE addrtrail_live SET revision=$1 WHERE cluster=$2 AND source='office'",[revision,cluster])
    await change(1)
    await assert.rejects(store.sync(),/behind/)
    assert.equal(store.healthy(),false)
    await change(2)
    await store.sync()
    assert.equal(store.healthy(),true)
  }finally{await lab.end()}
  console.log('Verified alternate PostgreSQL route after active connection loss and on cold start')
}finally{
  if(proxy.listening)proxy.close()
  for(const socket of connections)socket.destroy()
  await reader?.close()
  await store?.close()
}

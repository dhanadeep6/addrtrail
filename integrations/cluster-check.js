import {gateway} from './gateway.js'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'

const cluster=randomUUID(),viewer=randomUUID(),token=randomUUID()
const postgres={cluster,host:'127.0.0.1',port:15483,database:'postgres',user:'postgres',passwordEnv:'TRIAL_PASSWORD',localPlaintext:true}
const nodes=[]
async function launch(){
  const cwd=mkdtempSync(join(tmpdir(),'addrtrail-test-'))
  writeFileSync(join(cwd,'config.json'),JSON.stringify({postgres,port:0,viewer,sources:{sw:{kind:'switch',token}}}))
  const child=spawn(process.execPath,[resolve('server.js')],{cwd,stdio:['ignore','pipe','inherit']})
  const node={cwd,child}
  nodes.push(node)
  const [line]=await once(child.stdout,'data',{signal:AbortSignal.timeout(15000)})
  const url=String(line).trim().split(' ').at(-1)
  assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/)
  node.url=url
  return node
}
async function stop({child}){
  if(child.exitCode===null&&!child.signalCode){
    const done=once(child,'exit')
    child.kill()
    await done
  }
}
async function send(node,ip){
  const res=await fetch(node.url+'/api/snapshot',{method:'POST',headers:{connection:'close',authorization:'Bearer '+token},body:JSON.stringify({rows:[{ip,mac:'020000000001'}]})})
  assert.equal(res.status,200)
}
async function check(node,ip){
  for(let n=0;n<20;n++){
    const res=await fetch(node.url+'/api/status',{headers:{authorization:'Bearer '+viewer}})
    if((await res.json()).rows?.[0]?.ip===ip)return
    await wait(300)
  }
  assert.fail('Missing shared sample')
}
let edge
try{
  const first=await launch(),second=await launch()
  const routing=gateway([first,second].map(n=>({host:'127.0.0.1',port:Number(new URL(n.url).port)})),
    async n=>(await fetch('http://127.0.0.1:'+n.port+'/healthz')).ok)
  edge=routing.server
  await routing.refresh()
  edge.listen(0,'127.0.0.1')
  await once(edge,'listening')
  const front={url:'http://127.0.0.1:'+edge.address().port}
  await send(front,'192.0.2.10')
  await check(second,'192.0.2.10')
  await stop(first)
  await send(front,'192.0.2.11')
  const replacement=await launch()
  await check(replacement,'192.0.2.11')
  console.log('Verified two instances, primary loss, continued writes and replacement bootstrap')
}finally{
  edge?.close()
  for(const node of nodes){
    await stop(node)
    rmSync(node.cwd,{recursive:true,force:true})
  }
}

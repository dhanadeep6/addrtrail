import {gateway,tlsProbe} from '../integrations/gateway.js'
import {execFileSync} from 'node:child_process'
import {createServer,get} from 'node:https'
import {once} from 'node:events'
import {existsSync,readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

const openssl=process.platform==='win32'?'C:/Program Files/Git/usr/bin/openssl.exe':'openssl'
const listen=async server=>{
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  return {host:'127.0.0.1',port:server.address().port}
}
test('TLS gateway checks upstream identity, fails over and returns to the recovered primary',
  {skip:process.platform==='win32'&&!existsSync(openssl)},async t=>{
    const cwd=mkdtempSync(join(tmpdir(),'addrtrail-gateway-'))
    t.after(()=>rmSync(cwd,{recursive:true,force:true}))
    execFileSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-keyout','key.pem','-out','cert.pem',
      '-subj','/CN=dashboard.example','-addext','subjectAltName=DNS:dashboard.example'],{cwd,stdio:'pipe'})
    const cert=readFileSync(join(cwd,'cert.pem')),key=readFileSync(join(cwd,'key.pem'))
    const healthy=[true,true]
    const nodes=[]
    for(const i of [0,1]){
      const server=createServer({cert,key},(req,res)=>{
        if(req.url==='/healthz')res.statusCode=healthy[i]?200:503
        res.end(String(i))
      })
      t.after(()=>server.close())
      nodes.push(await listen(server))
    }
    const name='dashboard.example'
    assert.equal(await tlsProbe('wrong.example',cert)(nodes[0]),false)
    const routing=gateway(nodes,tlsProbe(name,cert))
    const front=await listen(routing.server)
    t.after(()=>routing.server.close())
    const read=()=>new Promise((ok,fail)=>{
      get({...front,servername:name,ca:cert,agent:false,signal:AbortSignal.timeout(3000)},res=>{
        let text=''
        res.on('data',part=>text+=part)
        res.on('end',()=>ok(text))
      }).on('error',fail)
    })
    await routing.refresh()
    assert.equal(await read(),'0')
    healthy[0]=false
    await routing.refresh()
    assert.equal(await read(),'1')
    healthy[1]=false
    await routing.refresh()
    await assert.rejects(read())
    healthy[0]=true
    await routing.refresh()
    assert.equal(await read(),'0')
})

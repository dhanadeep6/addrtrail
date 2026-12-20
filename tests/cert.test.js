import {execFileSync,spawn} from 'node:child_process'
import {once} from 'node:events'
import {X509Certificate} from 'node:crypto'
import {get} from 'node:https'
import {existsSync,readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

const openssl=process.platform==='win32'?'C:/Program Files/Git/usr/bin/openssl.exe':'openssl'
test('HTTPS verifies reader certificates and rejects shared viewer tokens in certificate mode',
  {skip:process.platform==='win32'&&!existsSync(openssl)},async t=>{
    const cwd=mkdtempSync(join(tmpdir(),'leasewatch-tls-'))
    t.after(()=>rmSync(cwd,{recursive:true,force:true}))
    const run=(...args)=>execFileSync(openssl,args,{cwd,stdio:'pipe'})
    const read=name=>readFileSync(join(cwd,name))
    run('req','-x509','-newkey','rsa:2048','-nodes','-days','1','-keyout','key.pem','-out','cert.pem','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-addext','basicConstraints=critical,CA:TRUE')
    run('req','-newkey','rsa:2048','-nodes','-keyout','user.key','-out','user.csr','-subj','/CN=operator')
    run('x509','-req','-in','user.csr','-CA','cert.pem','-CAkey','key.pem','-CAcreateserial','-days','1','-out','user.pem')
    const fingerprint=new X509Certificate(read('user.pem')).fingerprint256
    for(const requireClientCertificate of [false,true]){
    const cfg={requireClientCertificate,cert:'cert.pem',key:'key.pem',clientCA:'cert.pem',readers:{[fingerprint]:'viewer'},port:0,viewer:'v'.repeat(64)}
    writeFileSync(join(cwd,'config.json'),JSON.stringify(cfg))
    const child=spawn(process.execPath,[resolve('server.js')],{cwd})
    try{
      const [message]=await once(child.stdout,'data',{signal:AbortSignal.timeout(5000)})
      const url=String(message).trim().split(' ').at(-1)+'/api/status'
      function status(opts){
        return new Promise((ok,fail)=>get(url,{ca:read('cert.pem'),agent:false,...opts},r=>{r.resume();ok(r.statusCode)}).on('error',fail))
      }
      if(requireClientCertificate)await assert.rejects(status({}))
      else assert.equal(await status({headers:{authorization:'Bearer '+cfg.viewer}}),403)
      assert.equal(await status({cert:read('user.pem'),key:read('user.key')}),200)
    }finally{
      if(child.exitCode===null){const done=once(child,'exit');child.kill();await done}
    }
    }
  })

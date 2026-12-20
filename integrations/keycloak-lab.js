import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync,chmodSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {login} from './login.js'

const origin='https://dashboard.example'
const file=fileURLToPath(import.meta.url)
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',timeout:180000}).trim()
const image='quay.io/keycloak/keycloak:26.4.7@sha256:9409c59bdfb65dbffa20b11e6f18b8abb9281d480c7ca402f51ed3d5977e6007'
async function lab(){
  const dir=mkdtempSync(join(tmpdir(),'addrtrail-keycloak-'))
  const key=join(dir,'key.pem'),cert=join(dir,'cert.pem')
  const openssl=process.platform==='win32'?'C:/Program Files/Git/usr/bin/openssl.exe':'openssl'
  const secret=randomUUID(),password=randomUUID(),user=randomUUID()
  let id
  try{
    execFileSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-keyout',key,'-out',cert,
      '-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1,DNS:localhost'],{stdio:'pipe'})
    const realm={realm:'addrtrail',enabled:true,sslRequired:'all',
      clients:[{clientId:'dashboard',enabled:true,secret,publicClient:false,standardFlowEnabled:true,redirectUris:[origin+'/auth/callback']}],
      users:[{id:user,username:'lab',firstName:'Lab',lastName:'Tester',enabled:true,email:'lab@example.org',emailVerified:true,
        credentials:[{type:'password',value:password,temporary:false}]}]}
    const config=join(dir,'addrtrail-realm.json')
    writeFileSync(config,JSON.stringify(realm))
    // Files contain only ephemeral lab values. Parent directory remains private.
    for(const f of [key,cert,config])chmodSync(f,0o644)
    id=docker('create','-p','127.0.0.1::8443','--entrypoint','/bin/sh',image,'-ec',
      'mkdir -p /opt/keycloak/data/import && cp /tmp/realm.json /opt/keycloak/data/import/addrtrail-realm.json && exec /opt/keycloak/bin/kc.sh start-dev --import-realm --https-certificate-file=/tmp/cert.pem --https-certificate-key-file=/tmp/key.pem')
    assert.match(id,/^[a-f0-9]{64}$/)
    docker('cp',cert,id+':/tmp/cert.pem')
    docker('cp',key,id+':/tmp/key.pem')
    docker('cp',config,id+':/tmp/realm.json')
    docker('start',id)
    const port=Number(docker('port',id,'8443/tcp').split(':').at(-1))
    execFileSync(process.execPath,[file,'--client',String(port)],{timeout:155000,stdio:'inherit',
      env:{...process.env,NODE_EXTRA_CA_CERTS:cert,LAB_USER:user,LAB_SECRET:secret,LAB_PASSWORD:password}})
  }finally{
    if(id)docker('rm','-f','-v',id)
    rmSync(dir,{recursive:true,force:true})
  }
}

async function testProvider(port){
  const base='https://127.0.0.1:'+port,issuer=base+'/realms/addrtrail'
  for(let n=0;n<65;n++){
    try{if((await fetch(issuer+'/.well-known/openid-configuration',{signal:AbortSignal.timeout(1500)})).ok)break}catch{}
    await wait(1500)
  }
  const settings={origin,issuer,clientId:'dashboard',secretEnv:'LAB_SECRET',accounts:{[process.env.LAB_USER]:{role:'viewer',sites:['Trial']}}}
  for(const permitted of [true,false]){
    const auth=await login(permitted?settings:{...settings,accounts:{unknown:{role:'monitor'}}})
    async function call(url,cookie){
      let status,headers
      await auth.handle({method:'GET',url,headers:{cookie}},{writeHead:(s,h)=>{status=s;headers=h},end(){}})
      return {status,headers}
    }
    const start=await call('/auth/login')
    assert.equal(new URL(start.headers.location).origin,base)
    const page=await fetch(start.headers.location,{redirect:'error'})
    const form=(await page.text()).match(/<form[^>]+action="([^"]+)"/i)?.[1]
    assert.ok(form,'Keycloak sign-in form unavailable')
    const action=new URL(form.replaceAll('&amp;','&'))
    assert.equal(action.origin,base)
    const cookie=page.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')
    const result=await fetch(action,{method:'POST',redirect:'manual',headers:{cookie},
      body:new URLSearchParams({username:'lab',password:process.env.LAB_PASSWORD})})
    assert.equal(result.status,302)
    const dest=new URL(result.headers.get('location'))
    assert.equal(dest.origin,origin)
    const callback=await call(dest.pathname+dest.search,start.headers['set-cookie'][0].split(';')[0])
    assert.equal(callback.status,permitted?303:403)
    if(permitted)assert.deepEqual(auth.account({headers:{cookie:callback.headers['set-cookie'][1]}}),settings.accounts[process.env.LAB_USER])
  }
  console.log('Verified Keycloak authorization code, signed token, site-scoped session and denied account')
}
if(process.argv[2]==='--client')await testProvider(Number(process.argv[3]))
else await lab()

import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {X509Certificate,createPrivateKey} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {readPrivate} from '../assurance.js'
import {validateReaders} from '../access.js'
import {ttl} from '../status.js'

export function validateDeployment(c){
  validateReaders(c)
  if(c.bind!=='0.0.0.0'||(c.port??8443)!==8443||c.cert!=='private/server.crt'||c.key!=='private/server.key')
    throw Error('Match the Compose bind, port and certificate paths')
  if(c.clientCA||c.directoryFile||c.baselineFile||c.oidc||c.postgres)throw Error('Use a custom deployment with required mounts and integrations')
  const sources=Object.values(c.sources||{})
  const tokens=[c.viewer,c.monitor,...(c.siteReaders||[]).map(r=>r.token),...sources.map(s=>s.token)]
  if(!sources.length||sources.some(s=>!Object.hasOwn(ttl,s.kind))||tokens.some(t=>typeof t!=='string'||t.length<32)||new Set(tokens).size!==tokens.length)
    throw Error('Configure sources and distinct viewer, monitor and collector tokens')
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const c=readPrivate('config.json')
  validateDeployment(c)
  const cert=new X509Certificate(readFileSync(c.cert))
  if(!cert.checkPrivateKey(createPrivateKey(readFileSync(c.key)))||Date.now()<Date.parse(cert.validFrom)||Date.now()>=Date.parse(cert.validTo))
    throw Error('Certificate dates or private key mismatch')
  const compose=(...args)=>execFileSync('docker',['compose','-f','compose.live.yaml',...args],{stdio:'inherit'})
  compose('config','--quiet')
  console.log('Basic Compose configuration and local key pair passed. Check DNS, trust chain and feed readiness separately.')
  if(process.argv.length===3&&process.argv[2]==='--apply')compose('up','--build','--wait','--wait-timeout','90')
}

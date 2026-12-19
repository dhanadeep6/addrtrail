import {readPrivate} from '../assurance.js'
import {validateReaders} from '../access.js'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

export const gates=['hardware','identity','securityReview','soak','failover','restore','upgrade','privacy','support']
export function inspect(config,evidence,revision){
  const checks={}
  try{validateReaders(config);checks.readerSettings=true}catch{checks.readerSettings=false}
  checks.tls=!!(config.cert&&config.key)
  checks.audit=config.audit===true
  checks.retention=Number.isInteger(config.retentionDays)&&config.retentionDays>=1&&config.retentionDays<=365
  checks.sources=Object.keys(config.sources||{}).length>0
  for(const gate of gates){
    const item=evidence?.[gate]
    checks[gate]=false
    if(!item||item.outcome!=='pass'||!item.reviewer?.trim()||item.revision!==revision||!item.file)continue
    try{
      const bytes=readFileSync(item.file)
      checks[gate]=bytes.length>0&&createHash('sha256').update(bytes).digest('hex')===item.sha256
    }catch{}
  }
  return checks
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [revision,path]=process.argv.slice(2)
  if(!/^[a-f0-9]{40}$/.test(revision||''))throw Error('Supply the candidate commit SHA and optional evidence JSON path')
  const checks=inspect(readPrivate('config.json'),readPrivate(path),revision)
  for(const [name,ok] of Object.entries(checks))console.log(ok?'Recorded':'Missing or invalid',name)
  console.log('Record completeness only. Reviewers must independently verify evidence and sign off.')
  if(Object.values(checks).includes(false))process.exitCode=1
}

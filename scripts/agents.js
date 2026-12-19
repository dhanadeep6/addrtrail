import {randomBytes} from 'node:crypto'
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs'
import {readPrivate} from '../assurance.js'
const config=readPrivate('config.json')
const changes=readPrivate(process.argv[2])
if(!Array.isArray(changes)||!changes.length)throw Error('Supply an array of agent changes')
const credentials=new Map(),seen=new Set()
for(const {action,name,site} of changes){
  if(typeof name!=='string'||!/^[a-z0-9][a-z0-9-]{0,62}$/i.test(name)||seen.has(name.toLowerCase())||
    /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(name))throw Error('Invalid or repeated host')
  seen.add(name.toLowerCase())
  const key=Object.keys(config.sources).find(k=>k.toLowerCase()===name.toLowerCase())
  if(action==='enroll'){
    if(key||name in config.sources||typeof site!=='string'||!site.trim()||site.length>100)throw Error('Enrollment requires a new host and site')
    config.sources[name]={kind:'agent',site:site.trim()}
  }else if(!key||config.sources[key].kind!=='agent'||!['revoke','rotate'].includes(action))throw Error('Expected an existing agent and rotate or revoke')
  if(action==='revoke')delete config.sources[key]
  else{
    const token=randomBytes(32).toString('hex')
    config.sources[key||name].token=token
    credentials.set(key||name,token)
  }
}
mkdirSync('private',{recursive:true,mode:0o700})
const path=mkdtempSync('private/agents-')
const save=(file,value)=>writeFileSync(path+'/'+file,value,{flag:'wx',mode:0o600})
for(const [name,token] of credentials)save(name+'.token',token)
save('config.json',JSON.stringify(config,null,2))
console.log('Staged changes only. Review and deploy from',path)

import {randomBytes} from 'node:crypto'
import {existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs'
import {ttl} from './status.js'
const token=()=>randomBytes(32).toString('hex')
export function configure(entries){
  const config=existsSync('config.json')?JSON.parse(readFileSync('config.json','utf8').replace(/^\uFEFF/,'')):
    {bind:'127.0.0.1',port:8443,cert:'',key:'',viewer:token(),monitor:token(),sources:{}}
  for(const arg of entries){
    const [kind,name,site='Default',...extra]=arg.split(':').map(s=>s.trim())
    if(!Object.hasOwn(ttl,kind)||!name||!site||name.length>100||site.length>100||extra.length||name in config.sources||
      Object.keys(config.sources).some(n=>n.toLowerCase()===name.toLowerCase()))throw Error('Use a unique source name, for example agent:FIN-014:HQ')
    config.sources[name]={kind,site,token:token()}
  }
  const tmp='config.'+token()+'.json'
  writeFileSync(tmp,JSON.stringify(config,null,2)+'\n',{mode:0o600,flag:'wx'})
  renameSync(tmp,'config.json')
}

import {randomBytes} from 'node:crypto'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
const token=()=>randomBytes(32).toString('hex')
const config=existsSync('config.json')?JSON.parse(readFileSync('config.json','utf8').replace(/^\uFEFF/,'')):
  {bind:'127.0.0.1',port:8443,cert:'',key:'',viewer:token(),monitor:token(),sources:{}}
for (const arg of process.argv.slice(2)){
  const [kind,name,site='Default',...extra]=arg.split(':')
  if(!['dhcp','switch','wifi','agent','radius'].includes(kind)||!name||!site||extra.length||name in config.sources) throw Error('Expected a new kind:name such as agent:FIN-014')
  config.sources[name]={kind,site,token:token()}
}
writeFileSync('config.json',JSON.stringify(config,null,2)+'\n',{mode:0o600})
console.log('Saved config.json. Keep it private and restart the server to load changes.')

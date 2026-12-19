import {readFileSync} from 'node:fs'
import {mapPage,pull} from '../plugins/adapter.js'
const [manifest,mode,input]=process.argv.slice(2)
if(!manifest||!['preview','send'].includes(mode))throw Error('Use plugin.js MANIFEST preview FILE or plugin.js MANIFEST send')
const json=path=>JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''))
const plugin=json(manifest)
if(mode==='preview'){
  console.log(JSON.stringify(mapPage(plugin,json(input),Math.floor(Date.now()/1000)),null,2))
}else{
  const {LEASEWATCH_TOKEN,LEASEWATCH_URL,NETWORK_API_TOKEN,NETWORK_API_URL}=process.env
  if(!LEASEWATCH_TOKEN||!LEASEWATCH_URL||!NETWORK_API_URL)throw Error('Missing collector settings')
  const url=new URL('/api/snapshot',LEASEWATCH_URL)
  if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))throw Error('Use HTTPS')
  const snapshot=await pull(plugin,NETWORK_API_URL,NETWORK_API_TOKEN)
  const response=await fetch(url,{method:'POST',headers:{authorization:'Bearer '+LEASEWATCH_TOKEN,'content-type':'application/json'},redirect:'error',signal:AbortSignal.timeout(20000),body:JSON.stringify(snapshot)})
  if(!response.ok)throw Error('Dashboard returned '+response.status)
  console.log('Accepted rows:',(await response.json()).accepted)
}

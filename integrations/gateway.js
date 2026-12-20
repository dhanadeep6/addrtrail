import net from 'node:net'
import https from 'node:https'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

// Proxy unopened streams only. Never replay an upload once the upstream has accepted bytes.
export function gateway(nodes,probe){
  if(!Array.isArray(nodes)||nodes.length<2||nodes.some(n=>!n.host||!Number.isInteger(n.port)||n.port<1||n.port>65535))throw Error('Configure at least two servers')
  let healthy=[],generation=0
  async function refresh(){
    const id=++generation
    const checks=await Promise.all(nodes.map(async n=>{try{return await probe(n)}catch{return false}}))
    if(id!==generation)return
    healthy=nodes.filter((n,i)=>checks[i])
  }
  const server=net.createServer({pauseOnConnect:true},client=>{
    const choices=healthy.slice()
    let socket
    client.on('error',()=>client.destroy())
    client.on('close',()=>socket?.destroy())
    function connect(){
      if(client.destroyed||!choices.length)return client.destroy()
      const {host,port}=choices.shift()
      const upstream=socket=net.connect({host,port})
      let started=false
      upstream.setTimeout(2000,()=>upstream.destroy())
      upstream.on('error',()=>upstream.destroy())
      upstream.once('close',()=>started?client.destroy():connect())
      upstream.once('connect',()=>{
        started=true
        upstream.setTimeout(0)
        client.pipe(upstream).pipe(client)
      })
    }
    connect()
  })
  return {server,refresh}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const config=JSON.parse(readFileSync(process.argv[2],'utf8'))
  const ca=config.ca?readFileSync(config.ca):undefined
  if(!config.servername)throw Error('Set the DNS name on the shared server certificates')
  const {server,refresh}=gateway(config.nodes,tlsProbe(config.servername,ca))
  await refresh()
  setInterval(refresh,3000)
  server.listen(config.port??9443,config.bind||'127.0.0.1')
}

export function tlsProbe(servername,ca){
  return ({host,port})=>new Promise(resolve=>{
    const req=https.get({host,port,servername,ca,path:'/healthz',agent:false,signal:AbortSignal.timeout(2000)},res=>{
      res.resume()
      resolve(res.statusCode===200)
    })
    req.on('error',()=>resolve(false))
  })
}

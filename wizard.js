import http from 'node:http'
import {randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {configure} from './configuration.js'

const key=randomBytes(32).toString('hex')
let used=false
const server=http.createServer(async(req,res)=>{
  res.setHeader('cache-control','no-store')
  res.setHeader('content-security-policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'")
  const host='127.0.0.1:'+server.address().port
  const files={'/':['wizard.html','text/html'],'/wizard.js':['wizard-ui.js','text/javascript'],'/style.css':['public/style.css','text/css']}
  if(req.headers.host===host&&req.method==='GET'&&Object.hasOwn(files,req.url)){
    const [path,type]=files[req.url]
    res.setHeader('content-type',type+'; charset=utf-8')
    return res.end(readFileSync(new URL(path,import.meta.url)))
  }
  if(used||req.method!=='POST'||req.url!=='/save'||req.headers.host!==host||
    req.headers.origin!=='http://'+host||req.headers.authorization!=='Bearer '+key){
    res.writeHead(403);return res.end()
  }
  try{
    let raw=''
    req.setEncoding('utf8')
    for await(const part of req){raw+=part;if(raw.length>16384)throw Error()}
    const entries=JSON.parse(raw)
    if(used||!Array.isArray(entries)||!entries.length||entries.length>100)throw Error()
    configure(entries)
    used=true
    res.end('Saved config.json. Start or restart the server with npm start. Use the viewer token from the file to sign in.')
    server.close()
  }catch{
    res.writeHead(400);res.end('Check for duplicate names, invalid fields or a read-only configuration. No sources added.')
  }
})
server.listen(0,'127.0.0.1',()=>console.log('Open http://127.0.0.1:'+server.address().port+'/#'+key))
setTimeout(()=>server.close(),600000).unref()

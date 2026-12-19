import {archive} from './archive.js'
import http from 'node:http'
import https from 'node:https'
import {readFileSync,mkdirSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {normalize,build,ttl,handoff} from './status.js'
import {sample} from './sample.js'

const demo=process.argv.includes('--demo')
const config=demo?{}:JSON.parse(readFileSync('config.json','utf8').replace(/^\uFEFF/,''))
const tls=config.cert&&config.key
const host=demo&&process.argv.includes('--container')?'0.0.0.0':config.bind||'127.0.0.1', port=config.port?? (demo?Number(process.argv[3]||8787):8443)
const sources=config.sources||{}
if(!demo){
  if(!tls && host!=='127.0.0.1') throw Error('TLS required for LAN access')
  const keys=[config.viewer,...(config.monitor!==undefined?[config.monitor]:[]),...Object.values(sources).map(s=>s.token)]
  if(keys.some(k=>typeof k!=='string'||k.length<32)||new Set(keys).size!==keys.length ||
    Object.values(sources).some(s=>!Object.hasOwn(ttl,s.kind))) throw Error('Use unique long tokens and valid source types')
  mkdirSync('data',{recursive:true})
}
const db=new DatabaseSync(demo?':memory:':'data/watch.db')
db.exec('CREATE TABLE IF NOT EXISTS snapshots(id TEXT PRIMARY KEY, payload TEXT); CREATE TABLE IF NOT EXISTS events(at INTEGER, payload TEXT)')
db.exec('CREATE TABLE IF NOT EXISTS transitions(id TEXT, payload TEXT)')
const frames=archive(db,config.frameLimit)
const now=()=>Math.floor(Date.now()/1000)
const cache=new Map(db.prepare('SELECT * FROM snapshots').all().filter(s=>Object.hasOwn(sources,s.id)).map(s=>[s.id,JSON.parse(s.payload)]).filter(([id,s])=>sources[id].kind===s.kind))
const collectors=new Map(Object.entries(sources).map(e=>['Bearer '+e[1].token,e]))
let previous=new Map()
const demoSwitch=now()-60
function report(time=now(),replay=false){
  const before=time<demoSwitch
  const current=demo?sample(time,before):Object.fromEntries(cache)
  const groups=new Map()
  for(const [name,s] of Object.entries(current)){
    const site=sources[name]?.site||'Default'
    if(!groups.has(site))groups.set(site,[])
    groups.get(site).push({...s,name})
  }
  const rows=[]
  for(const [site,feeds] of groups)for(const row of build(feeds,time))rows.push({...row,site})
  const health=Object.entries(demo?current:sources).map(([name,{kind}])=>{
    const s=current[name]
    return {name,kind,site:sources[name]?.site||'Default',at:s?.at,count:s?.rows.length||0,healthy:!!s&&time-s.at<=ttl[kind]}
  })
  const scopes=Object.entries(current).flatMap(([source,s])=>(s.scopes||[]).map(scope=>({...scope,source,site:sources[source]?.site||'Default',fresh:time-s.at<=ttl.dhcp})))
  if(!demo){
    const next=new Map(rows.map(r=>[JSON.stringify([r.site,r.mac,r.ip]),r]))
    const record=db.prepare('INSERT INTO events VALUES(?,?)')
    db.exec('BEGIN')
    try{
      for(const [k,r] of next){
        const old=previous.get(k)
        if(!old||['state','preferred','user','location','host','leased','confidence','owner','link'].some(f=>old[f]!==r[f])) record.run(time,JSON.stringify(r))
      }
      for(const [k,r] of previous) if(!next.has(k)) record.run(time,JSON.stringify({...r,state:'Removed',preferred:false}))
      db.exec('DELETE FROM events WHERE rowid <= (SELECT max(rowid) FROM events)-10000; COMMIT')
      previous=next
    }catch(e){db.exec('ROLLBACK');throw e}
  }
  if(!demo&&cache.size)frames.save({time,rows,health,scopes})
  const events=demo?rows.map(r=>({...r,at:r.seen||time-200})):db.prepare('SELECT * FROM events ORDER BY rowid DESC LIMIT 500').all().map(e=>({...JSON.parse(e.payload),at:e.at}))
  const transitions=demo?before?[]:[{owner:'Fin-014',at:demoSwitch,from:{link:'Wi-Fi',ip:'10.20.4.101'},to:{link:'Ethernet',ip:'10.20.4.102'},target:'10.20.0.10'}]:
    db.prepare('SELECT * FROM transitions ORDER BY rowid DESC LIMIT 500').all().map(e=>({...JSON.parse(e.payload),owner:e.id}))
  const range=demo?{oldest:now()-3600,newest:now(),count:61}:frames.range()
  return {demo,time,health,rows,events,transitions,scopes,range,replay}
}
if(!demo) setInterval(report,15000).unref()
async function handle(req,res){
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'")
  function send(status,data){res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data))}
  const file={'/':'index.html','/explore.js':'explore.js','/app.js':'app.js','/style.css':'style.css'}
  if(req.method==='GET'&&Object.hasOwn(file,req.url)){
    res.setHeader('Content-Type',{'/':'text/html','/explore.js':'text/javascript','/app.js':'text/javascript','/style.css':'text/css'}[req.url]+'; charset=utf-8')
    return res.end(readFileSync('public/'+file[req.url]))
  }
  const auth=req.headers.authorization
  if(req.method==='GET'&&req.url==='/api/status'){
    if(!demo&&config.monitor&&auth==='Bearer '+config.monitor){
      const health=Object.entries(sources).map(([name,s])=>{
        const snap=cache.get(name)
        return {name,kind:s.kind,site:s.site||'Default',at:snap?.at,count:snap?.rows.length||0,healthy:!!snap&&now()-snap.at<=ttl[s.kind]}
      })
      return send(200,{monitor:true,time:now(),rows:[],events:[],transitions:[],health})
    }
    if(!demo&&auth!=='Bearer '+config.viewer) return send(401,'Viewer token required')
    return send(200,report())
  }
  if(req.method==='GET'&&req.url.startsWith('/api/replay?')){
    if(!demo&&auth!=='Bearer '+config.viewer)return send(401,'Viewer required')
    const at=Number(new URLSearchParams(req.url.split('?')[1]).get('at'))
    if(!Number.isSafeInteger(at)||at<=0||at>now())return send(400,'Invalid time')
    if(demo&&at>=now()-3600)return send(200,report(at,true))
    const frame=frames.read(at)
    if(!frame)return send(404,'No sample within 90 seconds before the selected time.')
    const events=db.prepare('SELECT * FROM events WHERE at<=? ORDER BY rowid DESC LIMIT 500').all(frame.time).map(e=>({...JSON.parse(e.payload),at:e.at}))
    const transitions=db.prepare("SELECT * FROM transitions WHERE json_extract(payload,'$.at')<=? ORDER BY rowid DESC LIMIT 500").all(frame.time).map(e=>({...JSON.parse(e.payload),owner:e.id}))
    return send(200,{...frame,replay:true,events,transitions,range:frames.range()})
  }
  if(!demo&&req.method==='GET'&&req.url.startsWith('/api/history?')){
    if(auth!=='Bearer '+config.viewer)return send(401,'Viewer required')
    const params=new URLSearchParams(req.url.slice(req.url.indexOf('?')+1))
    const ip=params.get('ip'), site=params.get('site')||'Default', at=Number(params.get('at'))
    if(!ip||!Number.isSafeInteger(at)||at<=0||at>now())return send(400,'Specify ip, site and past Unix time')
    const records=db.prepare("SELECT at, payload FROM events WHERE at<=? AND json_extract(payload,'$.ip')=? AND coalesce(json_extract(payload,'$.site'),'Default')=? ORDER BY rowid DESC LIMIT 25").all(at,ip,site)
    return send(200,{ip,site,at,changes:records.map(e=>({...JSON.parse(e.payload),at:e.at}))})
  }
  if(!demo&&req.method==='POST'&&req.url==='/api/snapshot'){
    const entry=collectors.get(auth)
    if(!entry) return send(401,'Unknown collector')
    const [id,s]=entry
    try{
      let size=0,parts=[]
      for await(const part of req){
        if((size+=part.length)>8388608) return send(413,'Too large')
        parts.push(part)
      }
      const body=JSON.parse(Buffer.concat(parts).toString().replace(/^\uFEFF/,''))
      if(s.kind==='agent'&&body.host?.toLowerCase()!==id.toLowerCase()) return send(403,'Agent hostname mismatch')
      const snapshot=normalize(s.kind,body,now())
      const move=handoff(cache.get(id),snapshot)
      if(move)move.site=s.site||'Default'
      db.exec('BEGIN')
      try{
        db.prepare('INSERT OR REPLACE INTO snapshots VALUES (?,?)').run(id,JSON.stringify(snapshot))
        if(move){
          db.prepare('INSERT INTO transitions VALUES (?,?)').run(id,JSON.stringify(move))
          db.exec('DELETE FROM transitions WHERE rowid <= (SELECT max(rowid) FROM transitions)-10000')
        }
        db.exec('COMMIT')
      }catch(err){db.exec('ROLLBACK');throw err}
      cache.set(id,snapshot)
      return send(200,{accepted:snapshot.rows.length})
    }catch{return send(400,'Could not save snapshot. Check fields, timestamps and storage.')}
  }
  send(404,'Unknown route')
}
const server=tls?https.createServer({key:readFileSync(config.key),cert:readFileSync(config.cert)},handle):http.createServer(handle)
server.listen(port,host,()=>console.log('Leasewatch '+(demo?'demo ':'')+(tls?'https':'http')+'://'+host+':'+server.address().port))

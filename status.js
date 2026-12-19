import {isIPv4} from 'node:net'

export const ttl = {dhcp:300, switch:180, wifi:180, radius:180, agent:90}
export function normalize(kind, body, now) {
  if (!Array.isArray(body.rows) || body.rows.length>50000) throw Error('Expected rows array')
  const str = s => {
    if (s == null) return ''
    if (typeof s !== 'string' || s.length>255) throw Error('Invalid field')
    return s.trim()
  }
  const host=str(body.host), user=str(body.user)
  if (kind==='agent' && !host) throw Error('Missing host')
  const rows=body.rows.map(r=>{
    const mac=str(r.mac).replace(/[-:.]/g,'').toUpperCase()
    const ip=str(r.ip)
    if (!/^[A-F0-9]{12}$/.test(mac) || (ip && !isIPv4(ip)) || (!ip && kind==='dhcp')) throw Error('Invalid MAC or IP')
    const seen=r.seen ?? now
    if (!Number.isSafeInteger(seen) || seen>now+15 || seen<0) throw Error('Invalid timestamp')
    if(kind==='agent' && (typeof r.up!=='boolean'||(r.up&&!ip))) throw Error('Invalid adapter state')
    return {mac,ip,seen,host:kind==='agent'?host:str(r.host),user:kind==='agent'?user:str(r.user),
      link:kind==='agent'?str(r.link):kind==='wifi'?'Wi-Fi':kind==='switch'?'Ethernet':str(r.link),
      location:str(r.location),up:kind!=='agent'||r.up,preferred:kind==='agent'&&r.up&&r.preferred===true}
  })
  const target=kind==='agent'?str(body.target):''
  if(target&&!isIPv4(target)) throw Error('Invalid route target')
  if(rows.filter(r=>r.preferred).length>1) throw Error('Multiple preferred routes')
  const scopes=[]
  if(kind==='dhcp'&&body.scopes!=null){
    if(!Array.isArray(body.scopes))throw Error('Invalid scope statistics')
    for(const {id,used,free} of body.scopes){
      if(!isIPv4(id)||![used,free].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('Invalid scope')
      scopes.push({id,used,free})
    }
  }
  return {kind,at:now,rows,target,scopes}
}

export function build(sources,now) {
  const leases=[], evidence=new Map(), pairs=new Map()
  for(const s of sources) for(const r of s.rows) {
    if(s.kind==='dhcp') leases.push({...r,source:s.name,stale:now-s.at>ttl.dhcp})
    else if(now-s.at<=ttl[s.kind] && now-r.seen<=ttl[s.kind]){
      if(!evidence.has(r.mac)) evidence.set(r.mac,[])
      evidence.get(r.mac).push({...r,kind:s.kind,source:s.name,target:s.target})
    }
  }
  const add=(r,leased)=>{
    const key=r.mac+'/'+r.ip
    if(!pairs.has(key)) pairs.set(key,{...r,leased})
  }
  leases.forEach(r=>add(r,true))
  for(const group of evidence.values()) for(const r of group)
    if(r.up && r.ip) add(r,false)
  const byIP=new Map()
  const result=Array.from(pairs.values(),r=>{
    const all=evidence.get(r.mac)||[]
    const exact=all.filter(e=>e.up&&e.ip===r.ip)
    const down=all.find(e=>!e.up)
    const port=all.find(e=>!e.ip&&e.up)
    const agent=exact.find(e=>e.kind==='agent')
    const network=exact.find(e=>e.kind!=='agent')
    const match=agent||network
    const identities=new Set(exact.map(e=>e.user.toLowerCase()).filter(Boolean))
    const owners=new Set(all.filter(e=>e.kind==='agent').map(e=>e.source||e.host))
    const otherIP=!agent&&all.find(e=>e.kind==='agent'&&e.up&&e.ip!==r.ip)
    const state=owners.size>1||match&&otherIP?'Conflict':match?(down||identities.size>1?'Conflict':'Observed'):down?'Disconnected':port?'MAC only':'Unconfirmed'
    const owner=owners.size===1?[...owners][0]:''
    const reports=[...(r.leased?[{kind:'dhcp',source:r.source,seen:r.seen,detail:r.stale?'Old lease snapshot':'Lease recorded'}]:[]),
      ...all.filter(e=>!e.ip||e.ip===r.ip||e.kind==='agent').map(e=>({source:e.source,kind:e.kind,seen:e.seen,
        detail:!e.up?'Adapter down':!e.ip?'MAC only':e.ip+(e.preferred?' preferred':'')+(e.location?' · '+e.location:'')}))]
    const corroborated=new Set(exact.map(e=>e.kind)).size>=2
    const row={corroborated,owner,reports,target:agent?.target||'',ip:r.ip,mac:r.mac,host:agent?.host||r.host||network?.host||down?.host||'',
      user:state==='Observed'?(agent?.user||exact.find(e=>e.user)?.user||''):'',state,leased:r.leased,
      link:match?.link||down?.link||port?.link||'',location:network?.location||port?.location||'',
      preferred:!!agent?.preferred && state==='Observed',seen:Math.max(0,...exact.map(e=>e.seen),down?.seen||0,port?.seen||0),
      sources:[...new Set([...(r.leased?[r.stale?'old':'dhcp']:[]),...exact.map(e=>e.kind),...(otherIP?['agent']:[]),...(down?['agent']:[]),...(port?[port.kind]:[])])]}
    if(match){
      if(!byIP.has(r.ip)) byIP.set(r.ip,[])
      byIP.get(r.ip).push(row)
    }
    return row
  })
  for(const rows of byIP.values()) if(rows.length>1) for(const r of rows) Object.assign(r,{state:'Conflict',user:'',preferred:false})
  for(const r of result){
    r.confidence=r.state==='Conflict'?'Disputed':r.state!=='Observed'?'Unverified':r.corroborated?'Corroborated':'Single feed'
    r.reason=r.state==='Conflict'?'Reports disagree about IP, adapter state, device or identity. User and route attribution withheld.':
      r.preferred?'Windows selected this source IP'+(r.target?' for '+r.target:' for the monitored destination')+'.':
      r.state==='Disconnected'?'The endpoint reported this adapter down. Its lease can remain valid.':
      r.state==='MAC only'?'The network saw this MAC address without confirming the IP.':
      r.state==='Unconfirmed'?'No recent evidence confirms this IP and MAC together.':
      r.sources.includes('agent')?'Windows reported the IP on an active adapter.':'A network feed reported this IP and MAC together.'
  }
  return result.sort((a,b)=>Number(b.preferred)-Number(a.preferred)||b.seen-a.seen)
}


export function handoff(before,after){
  if(!before||after.kind!=='agent'||after.at-before.at>ttl.agent||before.target!==after.target)return null
  const from=before.rows.find(r=>r.preferred), to=after.rows.find(r=>r.preferred)
  if(!from||!to||from.mac===to.mac)return null
  const point=r=>({link:r.link,ip:r.ip,mac:r.mac})
  return {at:after.at,from:point(from),to:point(to),target:after.target}
}

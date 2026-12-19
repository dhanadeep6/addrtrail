import {readFileSync} from 'node:fs'

// Never infer a domain from a short username or resolve a duplicate alias.
export function directory(entries=[]){
  const index=new Map()
  if(!Array.isArray(entries))throw Error('Expected a directory array')
  for(const entry of entries){
    if(typeof entry.id!=='string'||!entry.id.trim()||!Array.isArray(entry.aliases))throw Error('Invalid directory entry')
    for(const alias of entry.aliases){
      if(typeof alias!=='string'||!/^([^\s@\\]+@[^\s@\\]+|[^\s@\\]+\\[^\s@\\]+)$/.test(alias))throw Error('Use UPN or DOMAIN\\name')
      const key=alias.toLowerCase()
      index.set(key,index.has(key)&&index.get(key)!==entry.id?null:entry.id)
    }
  }
  return row=>{
    if(row.state!=='Observed'||!row.user)return
    const key=row.user.toLowerCase()
    if(index.has(key))row.directoryId=index.get(key)??'Ambiguous'
  }
}

const fields=['kind','site','vlan','vrf','router','switchName','ap','platform']
export function baseline(sources){
  return Object.fromEntries(Object.entries(sources).map(([name,s])=>[name,
    Object.fromEntries(fields.map(k=>[k,s[k]??(k==='site'?'Default':'')]))]))
}
export function drift(expected,current){
  if(!expected)return []
  const actual=baseline(current),out=[]
  for(const name of new Set([...Object.keys(expected),...Object.keys(actual)])){
    const before=Object.hasOwn(expected,name)?expected[name]:null
    const after=Object.hasOwn(actual,name)?actual[name]:null
    const changed=fields.filter(k=>String(before?.[k]??'')!==String(after?.[k]??''))
    if(changed.length)out.push({name,site:(after||before).site,change:!before?'Added':!after?'Removed':'Modified',fields:changed})
  }
  return out
}
export function readPrivate(path){
  return path?JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,'')):undefined
}

export function operations(db,days,alerts){
  if(days!==undefined&&(!Number.isInteger(days)||days<1||days>365))throw Error('retentionDays must be 1 to 365')
  db.exec('CREATE TABLE IF NOT EXISTS incidents(id TEXT PRIMARY KEY,at INTEGER,payload TEXT)')
  const save=db.prepare('INSERT OR IGNORE INTO incidents VALUES(?,?,?)')
  const clear=db.prepare('DELETE FROM incidents WHERE id=?')
  const active=new Set(db.prepare('SELECT id FROM incidents').all().map(r=>r.id))
  // Preserve first evidence until the condition clears. The incident log keeps resolved cases.
  db.exec('CREATE TABLE IF NOT EXISTS cases(at INTEGER,payload TEXT)')
  const record=db.prepare('INSERT INTO cases VALUES(?,?)')
  const list=db.prepare('SELECT payload FROM cases ORDER BY rowid DESC LIMIT 200')
  const prune=['events','frames','usage','bindings','changes','cases','incidents'].map(table=>db.prepare('DELETE FROM '+table+' WHERE at<?'))
  prune.push(...['snapshots','transitions'].map(table=>db.prepare("DELETE FROM "+table+" WHERE json_extract(payload,'$.at')<?")))
  let last=-Infinity
  return {
    purge(time,cache,previous){
      if(!days||time-last<60)return
      const cutoff=time-days*86400
      db.exec('BEGIN')
      try{
        for(const statement of prune)statement.run(cutoff)
        db.exec('COMMIT')
      }catch(e){db.exec('ROLLBACK');throw e}
      for(const [id,s] of cache)if(s.at<cutoff){
        cache.delete(id)
        for(const [key,row] of previous)if(row.reports.some(e=>e.source===id))previous.delete(key)
      }
      active.clear()
      for(const {id} of db.prepare('SELECT id FROM incidents').all())active.add(id)
      last=time
    },
    capture({rows,health,scopes,time}){
      const next=new Set()
      function flag(kind,site,key,subject,evidence){
        const id=JSON.stringify([kind,site,key])
        if(next.has(id))return
        next.add(id)
        if(active.has(id))return
        const payload=JSON.stringify({reference:alerts?.enqueue(kind,time,site),kind,site,subject,at:time,evidence})
        if(save.run(id,time,'{}').changes)record.run(time,payload)
      }
      db.exec('BEGIN')
      try{
        for(const h of health)if(!h.healthy)flag('Feed unavailable',h.site,h.name,h.name,[h.kind,h.at?'Last receipt '+h.at:'Never received'])
        for(const s of scopes)if(s.fresh&&s.used>0&&s.used>=9*s.free)flag('Pool at least 90% full',s.site,[s.source,s.id],s.source+' / '+s.id,[s.used+' used',s.free+' free'])
        for(const r of rows)if(r.state==='Conflict')flag('Disputed address',r.site,[r.vrf,r.vlan,r.ip,r.mac||r.owner],
          [r.ip,r.vrf,r.vlan,r.mac||r.owner].filter(Boolean).join(' / '),r.reports.slice(0,12).map(e=>[e.source,e.seen,e.detail].join(' · ')))
        for(const id of active)if(!next.has(id))clear.run(id)
        db.exec('DELETE FROM cases WHERE rowid <= (SELECT max(rowid) FROM cases)-2000; COMMIT')
      }catch(e){db.exec('ROLLBACK');throw e}
      active.clear()
      for(const id of next)active.add(id)
      return list.all().map(r=>JSON.parse(r.payload))
    }
  }
}

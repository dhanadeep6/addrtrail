import {handoff,ttl} from '../status.js'
import {randomUUID} from 'node:crypto'
import pg from 'pg'
import {database} from './database.js'

export async function shared(options,sources,save,retentionDays){
  const {cluster}=options
  if(typeof cluster!=='string'||!cluster)throw Error('Specify a cluster name')
  const pool=await database(options,pg.Pool)
  await pool.query(`CREATE TABLE IF NOT EXISTS addrtrail_live(
    cluster text NOT NULL, source text NOT NULL, revision bigint NOT NULL, observed bigint NOT NULL,
    payload jsonb NOT NULL, PRIMARY KEY(cluster,source))`)
  const revisions=new Map(),receipts=new Map()
  let last=0,ongoing=false,pruned=0
  function accept(id,revision,payload){
    if(!Object.hasOwn(sources,id)||sources[id].kind!==payload.kind||BigInt(revision)<=(revisions.get(id)??0n))return
    const {recentMoves=[],...snapshot}=payload
    const site=sources[id].site||'Default'
    const cutoff=Math.floor(Date.now()/1000)-ttl.agent
    save(id,sources[id],snapshot,recentMoves.filter(m=>m.site===site&&m.at>=cutoff))
    revisions.set(id,BigInt(revision))
    receipts.set(id,snapshot.at)
  }
  async function sync(){
    if(ongoing)return
    ongoing=true
    try{
      await pool.select()
      const now=Math.floor(Date.now()/1000)
      if(retentionDays&&now-pruned>=60){
        await pool.query('DELETE FROM addrtrail_live WHERE cluster=$1 AND observed<$2',[cluster,now-retentionDays*86400])
        pruned=now
      }
      const known=new Map(revisions)
      const {rows}=await pool.query('SELECT source,revision FROM addrtrail_live WHERE cluster=$1',[cluster])
      const present=new Map(rows.map(r=>[r.source,BigInt(r.revision)]))
      for(const [id,expected] of known){
        if(expected!==revisions.get(id))continue // concurrent local upload
        const actual=present.get(id)??0n
        if(actual>=expected)continue
        if(retentionDays&&receipts.get(id)<now-retentionDays*86400){
          revisions.delete(id)
          receipts.delete(id)
        }else throw Error('Database behind the last accepted snapshot')
      }
      const changed=rows.filter(r=>Object.hasOwn(sources,r.source)&&BigInt(r.revision)!==revisions.get(r.source))
      for(let i=0;i<changed.length;i+=20){
        const ids=changed.slice(i,i+20).map(r=>r.source)
        const batch=await pool.query('SELECT source,revision,payload FROM addrtrail_live WHERE cluster=$1 AND source=ANY($2::text[])',[cluster,ids])
        for(const r of batch.rows)accept(r.source,r.revision,r.payload)
      }
      last=Date.now()
    }catch(error){last=0;throw error}finally{ongoing=false}
  }
  await sync()
  const interval=setInterval(()=>sync().catch(()=>console.error('Shared snapshot sync unavailable')),2000)
  interval.unref()
  return {
    healthy:()=>Date.now()-last<12000,
    sync,
    status:pool.status,
    async publish(id,payload){
      if(payload.kind==='agent'){
        // Compare-and-swap keeps rapid handoffs ordered even when multiple nodes ingest.
        // Retry only a confirmed revision conflict, never an ambiguous network error.
        for(let attempt=0;attempt<5;attempt++){
          const prior=(await pool.query('SELECT revision,payload FROM addrtrail_live WHERE cluster=$1 AND source=$2',[cluster,id])).rows[0]
          const before=prior?.payload
          if(before&&before.at>payload.at)throw Error('Older snapshot')
          const site=sources[id].site||'Default'
          const recentMoves=(before?.recentMoves||[]).filter(m=>m.at>=payload.at-ttl.agent&&m.site===site)
          const move=before?.kind==='agent'?handoff(before,payload):null
          if(move)recentMoves.push({...move,site,reference:randomUUID()})
          const stored={...payload,recentMoves:recentMoves.slice(-32)}
          const args=[cluster,id,payload.at,stored]
          const result=prior
            ?await pool.query('UPDATE addrtrail_live SET revision=revision+1,observed=$3,payload=$4 WHERE cluster=$1 AND source=$2 AND revision=$5 RETURNING revision',[...args,prior.revision])
            :await pool.query('INSERT INTO addrtrail_live(cluster,source,revision,observed,payload) VALUES($1,$2,1,$3,$4) ON CONFLICT DO NOTHING RETURNING revision',args)
          if(!result.rowCount)continue
          accept(id,result.rows[0].revision,stored)
          return
        }
        throw Error('Concurrent agent update')
      }
      const result=await pool.query(`INSERT INTO addrtrail_live(cluster,source,revision,observed,payload)
        VALUES($1,$2,1,$3,$4) ON CONFLICT(cluster,source) DO UPDATE SET
        revision=addrtrail_live.revision+1, observed=excluded.observed, payload=excluded.payload
        WHERE excluded.observed>=addrtrail_live.observed RETURNING revision`,[cluster,id,payload.at,payload])
      if(!result.rowCount)throw Error('Older snapshot')
      accept(id,result.rows[0].revision,payload)
    },
    async close(){clearInterval(interval);await pool.close()}
  }
}

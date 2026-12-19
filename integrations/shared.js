import pg from 'pg'
import {readFileSync} from 'node:fs'

export async function shared(options,sources,save,retentionDays){
  const {host,port=5432,database,user,passwordEnv,ca,cluster}=options
  const password=process.env[passwordEnv]
  if(!password||!host||!database||!user||!cluster||typeof cluster!=='string')throw Error('Incomplete PostgreSQL settings')
  const local=['127.0.0.1','::1'].includes(host)
  const pool=new pg.Pool({host,port,database,user,password,max:5,connectionTimeoutMillis:4000,query_timeout:8000,
    ssl:local&&options.localPlaintext===true?false:{rejectUnauthorized:true,...(ca?{ca:readFileSync(ca)}:{})}})
  pool.on('error',()=>console.error('PostgreSQL connection unavailable'))
  await pool.query(`CREATE TABLE IF NOT EXISTS addrtrail_live(
    cluster text NOT NULL, source text NOT NULL, revision bigint NOT NULL, observed bigint NOT NULL,
    payload jsonb NOT NULL, PRIMARY KEY(cluster,source))`)
  const revisions=new Map()
  let last=0,ongoing=false,pruned=0
  function accept(id,revision,payload){
    if(!Object.hasOwn(sources,id)||sources[id].kind!==payload.kind||BigInt(revision)<=(revisions.get(id)??0n))return
    save(id,sources[id],payload)
    revisions.set(id,BigInt(revision))
  }
  async function sync(){
    if(ongoing)return
    ongoing=true
    try{
      const now=Math.floor(Date.now()/1000)
      if(retentionDays&&now-pruned>=60){
        await pool.query('DELETE FROM addrtrail_live WHERE cluster=$1 AND observed<$2',[cluster,now-retentionDays*86400])
        pruned=now
      }
      const {rows}=await pool.query('SELECT source,revision FROM addrtrail_live WHERE cluster=$1',[cluster])
      const present=new Set(rows.map(r=>r.source))
      for(const id of revisions.keys())if(!present.has(id))revisions.delete(id)
      const changed=rows.filter(r=>Object.hasOwn(sources,r.source)&&BigInt(r.revision)!==revisions.get(r.source))
      for(let i=0;i<changed.length;i+=20){
        const ids=changed.slice(i,i+20).map(r=>r.source)
        const batch=await pool.query('SELECT source,revision,payload FROM addrtrail_live WHERE cluster=$1 AND source=ANY($2::text[])',[cluster,ids])
        for(const r of batch.rows)accept(r.source,r.revision,r.payload)
      }
      last=Date.now()
    }finally{ongoing=false}
  }
  await sync()
  const interval=setInterval(()=>sync().catch(()=>console.error('Shared snapshot sync unavailable')),2000)
  interval.unref()
  return {
    healthy:()=>Date.now()-last<12000,
    sync,
    async publish(id,payload){
      const result=await pool.query(`INSERT INTO addrtrail_live(cluster,source,revision,observed,payload)
        VALUES($1,$2,1,$3,$4) ON CONFLICT(cluster,source) DO UPDATE SET
        revision=addrtrail_live.revision+1, observed=excluded.observed, payload=excluded.payload
        WHERE excluded.observed>=addrtrail_live.observed RETURNING revision`,[cluster,id,payload.at,payload])
      if(!result.rowCount)throw Error('Older snapshot')
      accept(id,result.rows[0].revision,payload)
    },
    async close(){clearInterval(interval);await pool.end()}
  }
}

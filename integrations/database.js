import {readFileSync} from 'node:fs'

// Select an existing writable endpoint. Database promotion and fencing belong to the operator.
export async function database(options,Pool){
  const {host,port=5432,database,user,passwordEnv,ca,alternates=[]}=options
  const password=process.env[passwordEnv]
  if(!password||!database||!user||!Array.isArray(alternates)||alternates.length>3)throw Error('Check PostgreSQL settings')
  const endpoints=[{host,port},...alternates].map(({host,port=5432})=>{
    if(typeof host!=='string'||!host||!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid database endpoint')
    const local=['127.0.0.1','::1'].includes(host)
    return {host,port,database,user,password,max:5,connectionTimeoutMillis:3000,query_timeout:8000,
      ssl:local&&options.localPlaintext===true?false:{rejectUnauthorized:true,...(ca?{ca:readFileSync(ca)}:{})}}
  })
  const pools=endpoints.map(settings=>{
    const pool=new Pool(settings)
    pool.on('error',()=>console.error('PostgreSQL connection unavailable'))
    return pool
  })
  let index=0,current=null,failovers=0,initialized=false
  async function select(){
    for(let i=0;i<pools.length;i++){
      const candidate=(index+i)%pools.length
      try{
        const result=await pools[candidate].query("SELECT NOT pg_is_in_recovery() AND current_setting('transaction_read_only')='off' AS writable")
        if(!result.rows[0]?.writable)continue
        if(index!==candidate&&initialized)failovers++
        initialized=true
        index=candidate
        current=pools[index]
        return
      }catch{}
    }
    current=null
    throw Error('No writable PostgreSQL endpoint')
  }
  async function close(){await Promise.all(pools.map(p=>p.end()))}
  try{await select()}catch(e){await close();throw e}
  return {
    select,close,
    status:()=>({endpoint:current?index+1:null,failovers}),
    async query(...args){
      if(!current)throw Error('No database endpoint')
      return current.query(...args)
    }
  }
}

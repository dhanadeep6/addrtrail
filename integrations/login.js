import {randomBytes} from 'node:crypto'

const random=()=>randomBytes(32).toString('base64url')
const cookie=(req,key)=>req.headers.cookie?.split(/; */).find(v=>v.startsWith(key+'='))?.slice(key.length+1)
const set=(key,value,seconds)=>key+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+seconds
const session='__Host-addrtrail',challenge='__Host-atlogin'

export async function login(settings,api,env=process.env){
  const {issuer,origin,clientId,secretEnv,accounts}=settings
  const secret=env[secretEnv]
  const provider=new URL(issuer)
  if(provider.protocol!=='https:'||provider.username||provider.password||provider.search||provider.hash||
    new URL(origin).origin!==origin||!origin.startsWith('https://')||!clientId||!secret||
    !accounts||!Object.keys(accounts).length)throw Error('Check OIDC settings')
  for(const entry of Object.values(accounts)){
    if(!['monitor','viewer'].includes(entry.role)||entry.sites!==undefined&&
       (entry.role!=='viewer'||!Array.isArray(entry.sites)||!entry.sites.length||entry.sites.some(s=>typeof s!=='string'||!s.trim())))throw Error('Invalid OIDC account')
  }
  api??=await import('openid-client')
  const client=await api.discovery(provider,clientId,secret,api.ClientSecretPost(secret))
  api.enableNonRepudiationChecks(client)
  const pending=new Map(),sessions=new Map()
  const callback=origin+'/auth/callback'
  function purge(){
    for(const map of [pending,sessions])for(const [key,v] of map)if(v.until<=Date.now())map.delete(key)
  }
  return {
    account(req){
      const entry=sessions.get(cookie(req,session))
      return entry?.until>Date.now()?entry.account:null
    },
    async handle(req,res){
      purge()
      const reject=()=>{res.writeHead(403);res.end('Sign-in unavailable or access denied. Return to the dashboard.')}
      const go=(location,cookies)=>{res.writeHead(303,{location,'set-cookie':cookies});res.end()}
      if(req.url==='/auth/logout'&&req.method==='POST'&&req.headers.origin===origin){
        sessions.delete(cookie(req,session))
        return go('/',[set(session,'',0)])
      }
      if(req.method!=='GET')return reject()
      if(req.url==='/auth/login'){
        if(pending.size>=1000)return reject()
        const state=random(),nonce=random(),verifier=api.randomPKCECodeVerifier()
        const code_challenge=await api.calculatePKCECodeChallenge(verifier)
        const url=api.buildAuthorizationUrl(client,{redirect_uri:callback,response_type:'code',scope:'openid',code_challenge_method:'S256',code_challenge,state,nonce})
        pending.set(state,{nonce,verifier,until:Date.now()+300000})
        return go(url.href,[set(challenge,state,300)])
      }
      if(!req.url.startsWith('/auth/callback?'))return reject()
      const url=new URL(req.url,origin),state=cookie(req,challenge),flow=pending.get(state)
      if(!flow||url.searchParams.get('state')!==state)return reject()
      pending.delete(state)
      try{
        const tokens=await api.authorizationCodeGrant(client,url,{pkceCodeVerifier:flow.verifier,expectedNonce:flow.nonce,expectedState:state,idTokenExpected:true})
        const claims=tokens.claims()
        if(!claims||claims.iss!==issuer||typeof claims.sub!=='string'||!Object.hasOwn(accounts,claims.sub)||sessions.size>=5000)return reject()
        const seconds=Math.min(3600,Math.floor(claims.exp-Date.now()/1000))
        if(!Number.isSafeInteger(seconds)||seconds<1)return reject()
        const id=random()
        sessions.delete(cookie(req,session))
        sessions.set(id,{account:accounts[claims.sub],until:Date.now()+seconds*1000})
        go('/',[set(challenge,'',0),set(session,id,seconds)])
      }catch{reject()}
    }
  }
}

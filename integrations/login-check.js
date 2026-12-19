// Signed synthetic ID tokens, no external provider or production keys.
import * as oidc from 'openid-client'
import {generateKeyPair,exportJWK,SignJWT} from 'jose'
import {login} from './login.js'
import assert from 'node:assert/strict'

const issuer='https://issuer.example/tenant/v2.0',origin='https://dashboard.example'
const {privateKey,publicKey}=await generateKeyPair('RS256')
const key={...await exportJWK(publicKey),kid:'test',alg:'RS256',use:'sig'}
let nonce
async function provider(url,options){
  const path=new URL(url).pathname
  if(path.endsWith('openid-configuration'))return Response.json({issuer,authorization_endpoint:issuer+'/authorize',
    token_endpoint:issuer+'/token',jwks_uri:issuer+'/keys',id_token_signing_alg_values_supported:['RS256']})
  if(path.endsWith('/keys'))return Response.json({keys:[key]})
  if(path.endsWith('/token')){
    const body=new URLSearchParams(options.body)
    assert.ok(body.get('code_verifier'))
    assert.equal(body.get('redirect_uri'),origin+'/auth/callback')
    const id_token=await new SignJWT({nonce}).setProtectedHeader({alg:'RS256',kid:'test'})
      .setIssuedAt().setSubject('operator').setExpirationTime('5m').setIssuer(issuer).setAudience('dashboard').sign(privateKey)
    return Response.json({access_token:'test',token_type:'Bearer',id_token})
  }
  throw Error('Unexpected provider route')
}
const api={...oidc,discovery:(server,id,metadata,auth)=>oidc.discovery(server,id,metadata,auth,{[oidc.customFetch]:provider})}
const auth=await login({issuer,origin,clientId:'dashboard',secretEnv:'TEST',accounts:{operator:{role:'monitor'}}},api,{TEST:'fixture'})
async function run(url,cookie){
  let status,headers
  await auth.handle({url,method:'GET',headers:{cookie}},{writeHead:(s,h)=>{status=s;headers=h},end(){}})
  return {status,headers}
}
for(const correct of [true,false]){
  const start=await run('/auth/login')
  const params=new URL(start.headers.location).searchParams
  assert.equal(params.get('code_challenge_method'),'S256')
  nonce=correct?params.get('nonce'):'different'
  const finish=await run('/auth/callback?code=demo&state='+params.get('state'),start.headers['set-cookie'][0].split(';')[0])
  assert.equal(finish.status,correct?303:403)
  if(correct)assert.equal(auth.account({headers:{cookie:finish.headers['set-cookie'][1]}}).role,'monitor')
}
console.log('Validated OIDC discovery, signed ID token, nonce mismatch and role mapping')

import {login} from '../integrations/login.js'
import test from 'node:test'
import assert from 'node:assert/strict'
const settings={origin:'https://office.example',issuer:'https://id.example',clientId:'app',secretEnv:'SECRET',accounts:{alice:{role:'viewer',sites:['HQ']}}}
test('OIDC binds nonce, state, verifier and site permissions to a single session',async()=>{
  let expected,subject='alice'
  const api={discovery:async()=>({}),ClientSecretPost:()=>{},enableNonRepudiationChecks:()=>{},
    randomPKCECodeVerifier:()=>'verifier',calculatePKCECodeChallenge:async()=>'challenge',
    buildAuthorizationUrl:(_,params)=>{expected=params;return new URL(settings.issuer)},
    authorizationCodeGrant:async(_,url,checks)=>{
      assert.equal(checks.expectedNonce,expected.nonce)
      assert.equal(checks.expectedState,expected.state)
      assert.equal(checks.pkceCodeVerifier,'verifier')
      return {claims:()=>({iss:settings.issuer,sub:subject,exp:Date.now()/1000+600})}
    }}
  const auth=await login(settings,api,{SECRET:'secret'})
  async function call(url,cookie='',method='GET'){
    let status,headers
    await auth.handle({url,method,headers:{cookie,origin:settings.origin}},{writeHead:(s,h)=>{status=s;headers=h},end:()=>{}})
    return {status,cookies:headers?.['set-cookie']}
  }
  const start=await call('/auth/login')
  const callback='/auth/callback?code=example&state='+expected.state
  assert.equal((await call(callback)).status,403)
  const state=start.cookies[0].split(';')[0]
  const result=await call(callback,state)
  assert.equal(result.status,303)
  assert.match(result.cookies[1],/Secure; HttpOnly; SameSite=Lax/)
  assert.equal((await call(callback,state)).status,403)
  const req={headers:{cookie:result.cookies[1].split(';')[0]}}
  assert.deepEqual(auth.account(req),settings.accounts.alice)
  await call('/auth/logout',req.headers.cookie,'POST')
  assert.equal(auth.account(req),null)
  subject='bob'
  const second=await call('/auth/login')
  assert.equal((await call('/auth/callback?state='+expected.state,second.cookies[0])).status,403)
})

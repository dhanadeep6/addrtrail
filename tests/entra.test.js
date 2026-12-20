import test from 'node:test'
import assert from 'node:assert/strict'
import {checkEntra} from '../integrations/entra-check.js'

test('Entra preflight sends no credentials and checks tenant and provider boundaries',async()=>{
  const issuer='https://login.microsoftonline.com/00000000-0000-0000-0000-000000000001/v2.0'
  const doc={issuer,response_types_supported:['code'],token_endpoint_auth_methods_supported:['client_secret_post'],
    id_token_signing_alg_values_supported:['RS256'],authorization_endpoint:issuer,token_endpoint:issuer,jwks_uri:issuer}
  const get=async(url,options)=>{
    assert.equal(url,issuer+'/.well-known/openid-configuration')
    assert.equal(options.redirect,'error')
    assert.equal(options.headers,undefined)
    return {ok:true,json:async()=>doc}
  }
  await checkEntra(issuer,get)
  await assert.rejects(checkEntra(issuer+'/other',get),/tenant-specific/)
  doc.jwks_uri='https://other.example'
  await assert.rejects(checkEntra(issuer,get),/endpoint/)
  doc.issuer='wrong'
  await assert.rejects(checkEntra(issuer,get),/metadata/)
})

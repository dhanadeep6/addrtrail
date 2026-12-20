import {pathToFileURL} from 'node:url'
import {readPrivate} from '../assurance.js'

export async function checkEntra(issuer,get=fetch){
  if(typeof issuer!=='string'||!/^https:\/\/login\.microsoftonline\.com\/[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\/v2\.0$/i.test(issuer))throw Error('Supply a tenant-specific Entra v2 issuer with tenant GUID')
  const response=await get(issuer+'/.well-known/openid-configuration',{redirect:'error',signal:AbortSignal.timeout(10000)})
  if(!response.ok)throw Error('Tenant discovery unavailable')
  const doc=await response.json()
  if(doc.issuer!==issuer||!doc.response_types_supported?.includes('code')||
     !doc.token_endpoint_auth_methods_supported?.includes('client_secret_post')||
     !doc.id_token_signing_alg_values_supported?.includes('RS256'))throw Error('Unexpected tenant metadata')
  for(const name of ['authorization_endpoint','token_endpoint','jwks_uri']){
    const url=new URL(doc[name])
    if(url.origin!=='https://login.microsoftonline.com'||url.username||url.password)throw Error('Unexpected provider endpoint')
  }
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  await checkEntra(readPrivate(process.argv[2]||'config.json').oidc?.issuer)
  console.log('Tenant discovery passed. Sign-in and account permissions still require interactive verification.')
}

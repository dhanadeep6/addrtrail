import {readPrivate,directory} from '../assurance.js'
import {writeFileSync,mkdirSync} from 'node:fs'
const [file,domain,output='private/directory.json']=process.argv.slice(2)
const source=readPrivate(file)
if(!source||source['@odata.nextLink'])throw Error('Supply a complete exported array of directory records')
const users=Array.isArray(source)?source:source.value
const entries=users.map(u=>{
  const id=u.id||u.ObjectGUID
  const upn=u.userPrincipalName||u.UserPrincipalName
  const sam=u.onPremisesSamAccountName||u.SamAccountName
  const aliases=[upn,domain&&sam?domain+'\\'+sam:null].filter(Boolean)
  if(!aliases.length)throw Error('Missing alias. Supply UPN or a single domain and SAM account name.')
  return {id,aliases}
})
directory(entries)
mkdirSync('private',{recursive:true,mode:0o700})
writeFileSync(output,JSON.stringify(entries),{flag:'wx',mode:0o600})
console.log('Directory entries written:',entries.length)

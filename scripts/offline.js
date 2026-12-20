import {execFileSync} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {readFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs'
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
const commit=git('rev-parse','HEAD')
mkdirSync('private',{recursive:true,mode:0o700})
const folder=mkdtempSync('private/offline-')
const name='addrtrail-'+commit.slice(0,12)+'.zip'
git('-c','core.autocrlf=false','archive','--format=zip','--output='+folder+'/'+name,commit)
const digest=createHash('sha256').update(readFileSync(folder+'/'+name)).digest('hex')
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const pkg=JSON.parse(git('show',commit+':package.json'))
if(Object.keys(pkg.dependencies||{}).length)throw Error('Extend the source SBOM for production packages before publishing')
const files=git('ls-tree','-rz','--name-only',commit).split('\0').filter(Boolean)
const components=files.map(file=>({
  type:'file',name:file,'bom-ref':'file:'+file,
  hashes:[{alg:'SHA-256',content:hash(execFileSync('git',['show',commit+':'+file]))}]
}))
const lock=JSON.parse(git('show',commit+':integrations/package-lock.json'))
for(const [path,item] of Object.entries(lock.packages)){
  if(!path)continue
  const name=path.split('node_modules/').at(-1)
  const ref='pkg:npm/'+name.replaceAll('@','%40')+'@'+item.version
  const [algorithm,digest]=item.integrity.split('-')
  if(algorithm!=='sha512')throw Error('Check package checksum type')
  components.push({type:'library',name,version:item.version,'bom-ref':path,purl:ref,scope:'optional',
    hashes:[{alg:'SHA-512',content:Buffer.from(digest,'base64').toString('hex')}]})
}
const sbom={serialNumber:'urn:uuid:'+randomUUID(),bomFormat:'CycloneDX',specVersion:'1.5',version:1,
  metadata:{component:{type:'application',name:pkg.name,version:pkg.version,'bom-ref':commit,
    licenses:[{license:{id:pkg.license}}],hashes:[{alg:'SHA-256',content:digest}]}},components}
const doc=JSON.stringify(sbom,null,2)+'\n'
writeFileSync(folder+'/source.cdx.json',doc)
writeFileSync(folder+'/SHA256SUMS',digest+'  '+name+'\n'+hash(doc)+'  source.cdx.json\n')
console.log(folder,commit,digest)

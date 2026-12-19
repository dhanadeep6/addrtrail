import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs'
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
const commit=git('rev-parse','HEAD')
mkdirSync('private',{recursive:true,mode:0o700})
const folder=mkdtempSync('private/offline-')
const name='leasewatch-'+commit.slice(0,12)+'.zip'
git('archive','--format=zip','--output='+folder+'/'+name,commit)
const digest=createHash('sha256').update(readFileSync(folder+'/'+name)).digest('hex')
writeFileSync(folder+'/SHA256SUMS',digest+'  '+name+'\n')
console.log(folder,commit,digest)

import {baseline,readPrivate} from '../assurance.js'
import {mkdirSync,writeFileSync} from 'node:fs'
mkdirSync('private',{recursive:true,mode:0o700})
const target=process.argv[2]||'private/baseline.json'
writeFileSync(target,JSON.stringify(baseline(readPrivate('config.json').sources),null,2),{flag:'wx',mode:0o600})
console.log('Review before configuring baselineFile:',target)

import {checkpoint} from './recovery.js'
if(!process.argv[2])throw Error('Provide a trusted backup path')
console.log('Verified staged database',await checkpoint(process.argv[2],'private/restore'))

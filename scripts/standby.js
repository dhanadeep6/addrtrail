import {checkpoint} from './recovery.js'
const folder=process.argv[2]
if(!folder)throw Error('Provide a protected standby directory')
console.log('Verified checkpoint',await checkpoint('data/watch.db',folder))

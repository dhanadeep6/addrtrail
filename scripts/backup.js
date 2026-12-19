import {DatabaseSync,backup} from 'node:sqlite'
import {mkdirSync,mkdtempSync} from 'node:fs'
mkdirSync('private',{recursive:true,mode:0o700})
const target=mkdtempSync('private/backup-')+'/watch.db'
const db=new DatabaseSync('data/watch.db',{readOnly:true})
try{
  await backup(db,target)
  const copy=new DatabaseSync(target,{readOnly:true})
  try{
    if(copy.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('Backup verification failed')
  }finally{copy.close()}
  console.log('Verified SQLite copy:',target)
}finally{db.close()}

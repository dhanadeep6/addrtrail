import {DatabaseSync,backup} from 'node:sqlite'
import {mkdirSync,mkdtempSync,renameSync} from 'node:fs'
import {join} from 'node:path'
import {gunzipSync} from 'node:zlib'

export async function checkpoint(source,folder){
  mkdirSync(folder,{recursive:true,mode:0o700})
  const dest=mkdtempSync(join(folder,'checkpoint-'))
  const temp=join(dest,'pending.db')
  const db=new DatabaseSync(source,{readOnly:true})
  try{await backup(db,temp)}finally{db.close()}
  const copy=new DatabaseSync(temp,{readOnly:true})
  try{
    if(copy.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Integrity check failed')
    for(const table of ['snapshots','events','transitions']){
      for(const {payload} of copy.prepare('SELECT payload FROM '+table).iterate())JSON.parse(payload)
    }
    for(const {payload} of copy.prepare('SELECT payload FROM frames').iterate()){
      if(!Array.isArray(JSON.parse(gunzipSync(payload)).rows))throw Error('Invalid archive')
    }
  }finally{copy.close()}
  const path=join(dest,'watch.db')
  renameSync(temp,path)
  return path
}

import {gzipSync,gunzipSync} from 'node:zlib'

// Retain actual samples. Never fill long outages with the last known identity.
export function archive(db,keep=1440){
  if(!Number.isInteger(keep)||keep<1||keep>10080)throw Error('frameLimit must be 1–10080')
  db.exec('CREATE TABLE IF NOT EXISTS frames(at INTEGER PRIMARY KEY, payload BLOB NOT NULL)')
  const last=db.prepare('SELECT max(at) AS at FROM frames')
  const insert=db.prepare('INSERT INTO frames VALUES(?,?)')
  const prune=db.prepare('DELETE FROM frames WHERE at <= (SELECT at FROM frames ORDER BY at DESC LIMIT 1 OFFSET ?)')
  const select=db.prepare('SELECT * FROM frames WHERE at<=? ORDER BY at DESC LIMIT 1')
  return {
    save({time,rows,health,scopes}){
      const prev=last.get().at
      if(prev!=null&&time-prev<60)return
      insert.run(time,gzipSync(JSON.stringify({rows,health,scopes}),{level:1}))
      prune.run(keep)
    },
    read(time){
      const frame=select.get(time)
      if(!frame||time-frame.at>90)return null
      return {...JSON.parse(gunzipSync(frame.payload)),time:frame.at}
    },
    range(){
      return db.prepare('SELECT min(at) AS oldest,max(at) AS newest,count(*) AS count FROM frames').get()
    }
  }
}

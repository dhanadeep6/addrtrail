export function reader(req,config){
  if(config.clientCA){
    if(!req.socket.authorized)return ''
    const fingerprint=req.socket.getPeerCertificate()?.fingerprint256
    return fingerprint&&Object.hasOwn(config.readers,fingerprint)?config.readers[fingerprint]:''
  }
  const auth=req.headers.authorization
  if(config.monitor&&auth==='Bearer '+config.monitor)return 'monitor'
  return config.viewer&&auth==='Bearer '+config.viewer?'viewer':''
}

export function validateReaders(config){
  if(!config.clientCA)return
  if(!config.cert||!config.key||!config.readers||!Object.values(config.readers).includes('viewer'))throw Error('Certificate mode requires TLS and at least one viewer')
  for(const [fingerprint,role] of Object.entries(config.readers)){
    if(!/^([A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(fingerprint)||!['viewer','monitor'].includes(role))throw Error('Invalid certificate fingerprint or role')
  }
}

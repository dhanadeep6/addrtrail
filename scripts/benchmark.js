import {normalize,build} from '../status.js'
const count=10000
const rows=Array.from({length:count},(_,i)=>({
  mac:'02'+i.toString(16).padStart(10,'0'),ip:'10.10.'+Math.floor(i/250)+'.'+(1+i%250)
}))
const sources=['dhcp','switch'].map(kind=>normalize(kind,{rows},100))
const start=performance.now()
const output=build(sources,100)
if(output.length!==count||!output.every(r=>r.state==='Observed'))throw Error('Unexpected correlation')
console.log(count+' simulated addresses correlated in '+Math.round(performance.now()-start)+' ms. In-memory only, excludes HTTP, storage and browser.')

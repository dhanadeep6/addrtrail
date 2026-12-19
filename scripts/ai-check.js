import {explain} from '../assistant.js'
import {sample} from '../sample.js'
import {build} from '../status.js'

const model=process.argv[2]
if(!model)throw Error('Supply an installed local Ollama model name')
const time=Math.floor(Date.now()/1000)
const feeds=Object.entries(sample(time)).map(([name,feed])=>({...feed,name}))
const report={time,rows:build(feeds,time),health:feeds.map(()=>({healthy:true})),scopes:[],transitions:[]}
const question='A laptop moved to Ethernet. In one sentence explain why its wireless IP might still appear in DHCP and give one check.'
console.log(await explain(model,question,report))
const answer=await explain(model,'Summarize the aggregate evidence in one sentence and give one check.',report)
console.log('Local model responded. Review for a retained lease and an independent verification step.')
console.log(answer)

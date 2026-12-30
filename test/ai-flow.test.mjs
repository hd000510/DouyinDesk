import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {LeadDesk} from '../lead-desk.mjs'
import {createAssist} from '../ai.mjs'

const config={model:'fixture',endpoint:'https://fixture.invalid/v1',key:'memory-only-key'}
const source=(id,text)=>({id,title:'作品'+id,role:'一级评论',text})
const account=i=>({uid:'author-'+i,name:'模拟昵称'+i,sources:[source('1','我的站刚刚上线自助充值，专门为团队提供接入服务。')]})
const respond=candidates=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({candidates})}}]})
const choose=id=>({id,source:1,level:'possible',reason:'本人提供服务'})
function setup(people,handle){
 const requests=[]
 const desk=new LeadDesk({
  load:async()=>{throw Error('不应启动浏览器')},
  assistant:(ai,options)=>createAssist(ai,{...options,request:async(url,opts)=>{
   assert.equal(url.hostname,'fixture.invalid')
   const input=JSON.parse(JSON.parse(opts.body).messages[1].content)
   requests.push(input)
   return handle(input,requests.length)
  }})
 })
 desk.account={id:'self',name:'模拟本人'}
 desk.videos=[...new Set(people.flatMap(p=>p.sources.map(s=>s.id)))].map(id=>({id,title:'作品'+id}))
 desk.saveAnalysis(people)
 const run=async(opts={})=>{
  await desk.route('retry-analysis',{ai:config,analysisId:desk.analysis.id,videoId:'',...opts})
  await desk.task.finished
  return desk.current()
 }
 return {desk,requests,run}
}

test('AI 按作品重筛先隔离同一账号的其它评论，不能混入其他标题或上层评论',async()=>{
 const a=account(0),b=account(1)
 a.sources.push({...source('2','不应发送的发言'),parentText:'不应发送的上层评论'})
 b.sources=[source('2','未选中的账号')]
 const {run,requests,desk}=setup([a,b],()=>respond([choose(1)]))
 await assert.rejects(desk.route('retry-analysis',{ai:config}),/选择/)
 await assert.rejects(run({videoId:'9'}),/不在当前批次/)
 await assert.rejects(run({analysisId:'stale'}),/已更新/)
 assert.equal(requests.length,0)
 const result=await run({videoId:'1'})
 assert.equal(result.outcome.state,'done')
 assert.deepEqual(requests[0].titles,['作品1'])
 assert.equal(requests[0].people.length,1)
 assert.equal(requests[0].people[0].sources.length,1)
 assert.doesNotMatch(JSON.stringify(requests),/模拟昵称|不应发送|未选中|author-/)
 assert.equal(result.candidates[0].sources.length,1)
 assert.deepEqual(result.resultVideos.map(v=>v.id),['1'])
 assert.deepEqual(result.analysisVideos.map(v=>v.id),['1','2'])
 assert.equal(result.scanned,1)
 assert.equal(desk.reviewComments({revision:result.revision}).total,1)
 await assert.rejects(desk.route('include-comment',{revision:result.revision,id:a.uid,index:1}),/不属于/)
 const all=await run()
 assert.equal(all.scanned,2)
 assert.equal(all.resultVideos.length,2)
 assert.equal(all.analysisScope,'')
})
test('并发失败后复用成功的同组批次，未完成名单不替换旧结果，不缓存密钥',async()=>{
 const people=Array.from({length:37},(_,i)=>account(i))
 const {run,requests,desk}=setup(people,async(input,round)=>{
  if(round===3)return Response.json({error:{message:'overloaded'}},{status:503})
  if(round===4)await wait(5)
  return respond(input.people.map(p=>choose(p.id)))
 })
 const revision=desk.revision
 const interrupted=await run()
 assert.equal(interrupted.outcome.state,'error')
 assert.equal(interrupted.revision,revision)
 assert.deepEqual(interrupted.resumeAI,{scope:'',done:3,total:4})
 assert.equal(interrupted.candidates.length,0)
 assert(!JSON.stringify(desk.current()).includes(config.key))
 assert(!JSON.stringify([...desk.analysis.cache]).includes(config.key))
 const finished=await run()
 assert.equal(finished.outcome.state,'done')
 assert.equal(finished.aiSummary.reused,3)
 assert.equal(finished.candidates.length,37)
 assert.equal(finished.candidates[0].level,'possible')
 assert.deepEqual(requests.map(r=>r.people[0].id),[1,13,25,37,25])
 assert.equal(finished.resumeAI,null)
 assert.equal(desk.analysis.cache,undefined)
 await run()
 assert.equal(requests.length,9)
})
test('模型、接口、示例、数据任意变化不会使用不匹配的旧判断',async()=>{
 for(const setting of ['model','host','examples','data']){
  const {run,requests,desk}=setup(Array.from({length:24},(_,i)=>account(i)),async(input,round)=>
   round===2?Response.json({error:{message:'overloaded'}},{status:503}):respond([]))
  await run()
  const opts={}
  if(setting==='model')opts.ai={...config,model:'other'}
  if(setting==='host')opts.ai={...config,endpoint:'https://fixture.invalid/other'}
  if(setting==='examples')opts.examples='更宽泛'
  if(setting==='data')desk.analysis.people[0].sources[0].text='更新后的评论'
  const result=await run(opts)
  assert.equal(result.aiSummary.reused,0,setting)
  assert.equal(requests.length,4,setting)
 }
})
test('只允许引用本人的有效发言编号，旧证据与编号冲突时拒绝，不混入本地判断',async()=>{
 const people=[0,1,2,3].map(account)
 for(const [i,p] of people.entries())p.sources=[source('1','我的 API 中转站上线第'+(i+1)+'天')]
 people[0].sources.push({id:'1',role:'楼中楼回复',title:'作品1',text:'我有',parentText:'我们站已上线'})
 const {run}=setup(people,()=>respond([
  {...choose(1),source:2},{...choose(2),source:0},
  {...choose(3),source:1,evidence:'他人原文'},
  {...choose(4),source:'999'}
 ]))
 const state=await run()
 assert.deepEqual(state.aiSummary,{selected:1,rejected:3,reused:0,total:1})
 assert.equal(state.candidates[0].evidence,'我有')
 assert.equal(state.candidates[0].sourceIndex,1)
 assert.equal(state.candidates.length,1)
 assert.equal(state.queue.length,0)
})
test('跨窗口编号对应正确发言，重复短句不降级',async()=>{
 const a=account(0)
 a.sources=Array.from({length:7},(_,i)=>source('1',i===6?'我有':'第'+i+'条'))
 const {run}=setup([a],()=>respond([choose(2)]))
 const result=await run()
 assert.equal(result.candidates[0].sourceIndex,6)
 assert.equal(result.candidates[0].sameText,undefined)
 assert.equal(result.candidates[0].level,'possible')
})

test('无关键词、单字、疑问句和表情都参与 AI 筛选，不经过本地关键词筛选',async()=>{
 const input=['我有','来测','求','？','哈哈哈','🙂','掺水全额退','一个没有关键词的普通句子','怎么弄','我用的也不错','123','有人吗','求地址','咱们可以试试']
 const people=input.map((text,i)=>({...account(i),sources:[source('1',text)]}))
 const {run,requests}=setup(people,input=>respond(input.people.map(row=>choose(row.id))))
 const state=await run()
 assert.equal(state.candidates.length,input.length)
 assert.deepEqual(requests.flatMap(r=>r.people.flatMap(p=>p.sources.map(s=>s.text))),input)
 assert(requests.every(r=>r.titles.length===1))
 assert.equal(state.queue.length,0)
})

test('两路 AI 并发可以交错推进，不需等待较慢的同批请求，最终顺序稳定',async()=>{
 const order=[]
 let release
 const pending=new Promise(resolve=>{release=resolve})
 const {run}=setup(Array.from({length:36},(_,i)=>account(i)),async(input,n)=>{
  if(n===1)await pending
  if(n===3)release()
  order.push(n)
  return respond(input.people.map(p=>choose(p.id)))
 })
 const timeout=setTimeout(release,1500)
 try{
  const state=await run()
  assert.deepEqual(order,[2,3,1])
  assert.deepEqual(state.candidates.map(p=>p.uid),Array.from({length:36},(_,i)=>'author-'+i))
 }finally{clearTimeout(timeout)}
})

test('单批限速仅重试受限请求并切换至串行，已成功批次不重发',async()=>{
 const {run,requests}=setup(Array.from({length:36},(_,i)=>account(i)),async(input,n)=>{
  if(n===1)return Response.json({error:{message:'rate limit'}},{status:429,headers:{'Retry-After':'0'}})
  await wait(8)
  return respond([])
 })
 const state=await run()
 assert.equal(state.outcome.state,'done')
 assert.deepEqual(requests.map(r=>r.people[0].id),[1,13,1,25])
 assert.equal(state.candidates.length,0)
})

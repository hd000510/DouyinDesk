import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {LeadDesk} from '../lead-desk.mjs'
import {mergePeople,signalFor,localOperators} from '../operator-screen.mjs'
import {videoLinkQueue,currentVideoId} from '../video-links.mjs'
import {createAssist} from '../ai.mjs'

const title='AI API 中转站，New API 实战'
const url='https://www.douyin.com/video/123'
const account={id:'selfA',name:'测试本人',uid:'selfA',publicId:'abc123'}
const operator=(uid,text='我自己的站刚上线自助充值。')=>({uid,name:'站长'+uid,text,role:'一级评论'})
const video=(id='123',output=[operator('A'),operator('B'),operator('C')])=>({id,title,read:output.length,replyRead:0,output})
function rig({browser={},...options}={}){
 const calls=[]
 const page={isClosed:()=>false,bringToFront:async()=>{},url:()=>'',context:()=>({newPage:async()=>({close:async()=>{},isClosed:()=>false,bringToFront:async()=>{}})})}
 const desk=new LeadDesk({
  load:async()=>({mcp:{getPage:async()=>page}}),inspect:async()=>null,delay:async(_,check)=>check(),
  ...options,
  browser:{
   readAccount:async p=>{calls.push(p===page?'identity':'identity-tab');return account},
   videoTabs:async()=>[{id:'123',page,visible:true,title}],
   readCurrentVideo:async()=>{calls.push('current');return video()},
   readVideo:async(_,entry,dm,monitor,args)=>{
    calls.push('video')
    const id=currentVideoId(entry.url)||'123'
    return args.skipVideo(id)?{id,duplicate:true}:video(id)
   },
   openProfile:async(_,person)=>{calls.push('profile '+person.uid);return person},
   getRelation:async()=>({state:'unfollowed'}),
   waitForRelation:async()=>({state:'following'}),
   followLead:async(_,person,monitor,commit)=>{commit();calls.push('follow '+person.uid);return 'following'},
   sendLead:async(_,person,msg,monitor,commit)=>{commit();calls.push('dm '+person.uid+' '+msg);return {status:'sent',detail:'已回读'}},
   ...browser
  }
 })
 desk.browserPage=page
 const run=async(action='link-queue',data={links:url})=>{
  await desk.route(action,data)
  await desk.task?.finished
  return desk.current()
 }
 const send=(ids=['A'],overrides={})=>({ids,accountId:account.id,revision:desk.revision,message:'你好，{昵称}',...overrides})
 return {desk,page,calls,run,send}
}

test('只接收单条抖音作品，剔除跟踪参数、重复、仿冒链接',()=>{
 const queue=videoLinkQueue('分享 '+url+'?x=1，https://www.douyin.com/search/test?modal_id=123 https://v.douyin.com/Ab_c/ https://douyin.com/note/456 https://douyin.com.invalid/video/123 https://www.douyin.com/user/abc')
 assert.deepEqual(queue.map(x=>x.status),['queued','duplicate','queued','queued','failed','failed'])
 assert.equal(queue[0].url,url)
 assert.equal(currentVideoId('https://www.douyin.com/jingxuan?modal_id=987'),'987')
})

test('经营者、提供方与用户意图分开，提问和无关行业不入选',()=>{
 for(const text of ['我们站刚上线自助充值','我就是站长','我自己搭了一个中转站','我家小站刚上线','我是站长，想找个稳定上游','自家的API站，招代理','我目前在运营一家 AI 中转站','我这边有自己的站，运营两年']){
  assert.equal(signalFor({text,title})?.level,'confirmed',text)
 }
 for(const text of ['我有API渠道','提供模型接口，支持按量计费','我这边可以提供API渠道','可以接 API 渠道']){
  assert.equal(signalFor({text,title})?.level,'possible',text)
 }
 for(const text of ['求推荐稳定的站','我不是站长','我自己搭的站，只是自用','我的站长不给充值','我也想开中转站','我是站长吗','求个稳定的上游','我是快递中转站站长','我用的中转站很好','求联系方式','我站在门口','你能提供API吗？','搭建教程','我在做中转站的外包']){
  assert.equal(signalFor({text,title,parentText:'我是站长'}),undefined,text)
 }
 assert.equal(signalFor({text:'我是站长',title:'地铁的一天'}),undefined)
})

test('合并同一账号的不同作品与回复，排除本人和只有作品介绍的作者',()=>{
 const parentText='求站'
 const rows=[operator('selfA'),{...operator('author'),role:'作者'},operator('A','我可以提供 API 渠道'),operator('A','我可以提供 API 渠道')]
 const people=mergePeople([video('123',rows),video('456',[{...operator('A'),role:'楼中楼回复',parentText}])],account)
 assert.equal(people.length,1)
 assert.equal(people[0].sources.length,2)
 const [p]=localOperators(people)
 assert.equal(p.level,'confirmed')
 assert.equal(p.sources[p.sourceIndex].parentText,parentText)
 assert.equal(p.sources[p.sourceIndex].id,'456')
})

test('链接队列按视频 ID 二次去重，仅预览，不自动关注；刷新旧名单失效',async()=>{
 const {desk,run,calls,send}=rig()
 const result=await run('link-queue',{links:[url,url,'https://v.douyin.com/short/','https://www.douyin.com/note/456'].join('\n')})
 assert.deepEqual(result.linkQueue.map(x=>x.status),['done','duplicate','duplicate','done'])
 assert.equal(result.candidates.length,3)
 assert.equal(result.candidates[0].sources.length,2)
 assert.deepEqual(calls,['identity','video','video','video'])
 const stale=send()
 await run('retry-analysis',{})
 assert.equal(calls.length,4)
 await assert.rejects(desk.route('send',stale),/重新勾选/)
})

test('读当前视频时使用相同上下文的新标签核验，并拒绝已切换的视频',async()=>{
 const {run,calls,desk,page}=rig()
 page.url=()=>url
 assert.deepEqual(await desk.route('tabs',{}),[{id:'123',title,kind:undefined,visible:true}])
 const result=await run('current',{videoId:'123'})
 assert.deepEqual(calls,['identity-tab','current'])
 assert.equal(result.account.id,account.id)
 assert.equal(result.candidates.length,3)
 const mismatch=await run('current',{videoId:'456'})
 assert.equal(mismatch.outcome.state,'error')
 assert.equal(mismatch.revision,result.revision)
 assert.equal(calls.length,2)
})

test('AI 仅认可本人原文，不把父评论或标题归给回复者，不截断到 24 人',async()=>{
 const people=Array.from({length:30},(_,i)=>operator('worker'+i))
 const {run,desk}=rig({browser:{readVideo:async()=>video('123',people)},assistant:()=>({
  operators:async(batch,examples,limit)=>{
   assert.equal(limit,30)
   return batch.map((p,i)=>({...p,name:'伪造姓名',level:'confirmed',evidence:i?'自助充值':title,reason:'自营'}))
  }
 })})
 const result=await run('link-queue',{links:url,ai:{}})
 assert.equal(result.candidates.length,29)
 assert.equal(result.candidates[0].name,'站长worker1')
 assert.equal(desk.current().method,'ai')
 const model=createAssist({endpoint:'https://example.org',model:'test',key:'fake'},{
  request:async(_,options)=>{
   const body=JSON.parse(options.body)
   assert(!body.messages[1].content.includes('worker'))
   return Response.json({choices:[{message:{content:JSON.stringify({candidates:[
    {id:1,level:'confirmed',evidence:'上层评论',reason:'无效'},
    {id:2,level:'possible',evidence:'自助充值',reason:'有效'}
   ]})}}]})
  }
 })
 const batch=mergePeople([video('123',people.slice(0,2).map(row=>({...row,parentText:'上层评论'})))],account)
 const ai=await model.operators(batch,'',2)
 assert.deepEqual(ai.map(row=>row.uid),['worker1'])
})

test('模型失败后原评论可在本地重筛，不再次访问抖音',async()=>{
 const {run,calls}=rig({assistant:()=>({operators:async()=>{throw Error('模型超时')}})})
 const failed=await run('link-queue',{links:url,ai:{}})
 assert.equal(failed.analysisReady,true)
 assert.equal(failed.outcome.state,'error')
 const result=await run('retry-analysis',{})
 assert.equal(result.candidates.length,3)
 assert.deepEqual(calls,['identity','video'])
})

test('仅处理勾选对象、替换昵称、去重、拦截重复提交，不启动后台补发',async()=>{
 const {desk,run,send,calls}=rig()
 await run()
 for(const data of [send([]),send(['B','B']),send(['forged']),send(['A'],{accountId:'other'}),send(['B'],{message:'  '}),send(['A'],{message:'a\nb'}),send(['A'],{message:'字'.repeat(301)})])
  await assert.rejects(desk.route('send',data))
 const state=await run('send',send(['B']))
 assert.deepEqual(calls,['identity','video','identity','profile B','follow B','dm B 你好，站长B'])
 assert.equal(state.queue[0].status,'sent')
 assert.equal(state.watching,false)
 await assert.rejects(desk.route('send',send(['B'])),/已有联系记录/)
})

test('已关注的跳过关注，待通过的不发私信，仅互关后手动补发',async()=>{
 let state='pending'
 const {run,send,calls,desk}=rig({browser:{getRelation:async()=>({state})}})
 await run()
 const queued=await run('send',send(['A']))
 assert.equal(queued.queue[0].status,'waiting_follow')
 assert.equal(queued.watching,false)
 assert(!calls.some(x=>/follow |dm /.test(x)))
 await assert.rejects(desk.route('return',{ids:['B']}),/更新/)
 state='mutual'
 const done=await run('return',{ids:['A']})
 assert.equal(done.queue[0].status,'sent')
 assert(!calls.some(x=>x.startsWith('follow ')))
 state='following'
 await run('send',send(['B']))
 assert(!calls.some(x=>x.startsWith('follow ')))
 assert.equal(calls.filter(x=>x.startsWith('dm ')).length,2)
})

test('发送前及批次内换号会停止，未操作的人不写历史',async()=>{
 let active=account
 const {run,send,calls,desk}=rig({browser:{readAccount:async()=>active}})
 await run()
 active={id:'other',uid:'other',name:'其他'}
 const mismatch=await run('send',send())
 assert.match(mismatch.status,/不一致/)
 assert.equal(mismatch.queue.length,0)
 active=account
 desk.delay=async()=>{active={id:'again',uid:'again',name:'另一账号'}}
 const partial=await run('send',send(['A','B']))
 assert.equal(partial.queue.length,1)
 assert.equal(partial.queue[0].status,'sent')
 assert(!calls.includes('profile B'))
})
test('提交结果不明时阻止重试，人工核对后才可解锁',async()=>{
 let count=0
 const {run,send,desk}=rig({browser:{sendLead:async(_,p,m,monitor,commit)=>{
  commit();count++
  return {status:'retry_dm',detail:'未见结果'}
 }}})
 await run()
 const state=await run('send',send())
 assert.equal(state.queue[0].status,'review')
 assert.equal(count,1)
 await assert.rejects(desk.route('retry-dm',{id:'A'}),/只有确认未提交/)
 await desk.route('resolve',{id:'A',result:'sent'})
 assert.equal(desk.current().queue[0].status,'sent')
})
test('仅在未提交时重试，最多三次；重试私信不再次关注',async()=>{
 let count=0
 const {run,send,calls}=rig({browser:{sendLead:async(_,p,m,monitor,commit)=>{
  if(++count<=3)return {status:'retry_dm',detail:'无私信入口'}
  commit()
  return {status:'sent',detail:'已发'}
 },getRelation:async()=>({state:count?'following':'unfollowed'})}})
 await run()
 assert.equal((await run('send',send())).queue[0].status,'retry_dm')
 assert.equal(count,3)
 assert.equal((await run('retry-dm',{id:'A'})).queue[0].status,'sent')
 assert.equal(calls.filter(c=>c.startsWith('follow ')).length,1)
})
test('遇到验证等待人工处理，未通过不恢复，恢复后换号会中止',async()=>{
 let blocked=false,current=account
 const {desk,run,send,calls}=rig({
  inspect:async()=>blocked?{kind:'verification',hard:true,text:'安全验证'}:null,
  browser:{readAccount:async()=>current,openProfile:async(_,p,monitor)=>{blocked=true;await monitor();return p}}
 })
 await run()
 await desk.route('send',send())
 const task=desk.task
 await wait(5)
 const {id}=desk.current().pause
 await assert.rejects(desk.route('resume',{id}),/安全验证/)
 blocked=false
 current={id:'new',uid:'new',name:'其他账号'}
 await desk.route('resume',{id})
 await task.finished
 assert.equal(desk.current().outcome.state,'error')
 assert.equal(desk.current().queue.length,0)
 assert(!calls.some(x=>/follow |dm /.test(x)))
})
test('暂停期间停止，已进入发送阶段的记录保留待核对，后续未处理',async()=>{
 const {desk,run,send,calls}=rig({browser:{sendLead:async(_,person,text,monitor,commit)=>{
  commit()
  desk.stop()
  await monitor()
 }}})
 await run()
 const outcome=await run('send',send(['A','B']))
 assert.equal(outcome.outcome.state,'stopped')
 assert.equal(outcome.queue[0].status,'review')
 assert(!calls.includes('profile B'))
})
test('排除和恢复、旧版历史锁定、重启恢复，账号数据和 API 密钥不混用',async t=>{
 const folder=mkdtempSync(path.join(tmpdir(),'desk-'))
 t.after(()=>rmSync(folder,{recursive:true,force:true}))
 const file=path.join(folder,'leads.json'),legacyFile=path.join(folder,'old.json')
 writeFileSync(legacyFile,JSON.stringify({'abc123:dm:C':{s:'已发'}}))
 const {desk,run,send}=rig({file,legacyFile})
 await run()
 await desk.route('exclude',{id:'B'})
 await assert.rejects(desk.route('send',send(['B'])),/排除/)
 await assert.rejects(desk.route('send',send(['C'])),/联系记录/)
 await run('send',send(['A'],{ai:{key:'sensitive-key'}}))
 const restored=rig({file,legacyFile}).desk
 assert.equal(restored.current().excluded.length,1)
 assert.equal(restored.current().queue.length,1)
 assert.equal(restored.current().candidates.length,2)
 await restored.route('restore-target',{id:'B'})
 assert.equal(restored.current().candidates.length,3)
 assert(!readFileSync(file,'utf8').includes('sensitive-key'))
})

test('视频队列停止后保留已读评论，继续时仅重读未完成的作品',async()=>{
 const reads=[]
 const {desk,run}=rig({browser:{readVideo:async(_,entry)=>{
  const id=currentVideoId(entry.url)
  reads.push(id)
  if(reads.length===2)desk.stop()
  return video(id)
 }}})
 const stopped=await run('link-queue',{links:url+' https://www.douyin.com/video/456'})
 assert.equal(stopped.outcome.state,'stopped')
 assert.equal(stopped.canResumeLinks,true)
 assert.equal(stopped.analysisReady,true)
 assert.deepEqual(stopped.linkQueue.map(item=>item.status),['done','queued'])
 const finished=await run('resume-links',{})
 assert.deepEqual(reads,['123','456','456'])
 assert.equal(finished.candidates[0].sources.length,2)
 assert.equal(finished.canResumeLinks,false)
})
test('后台回关检查仅覆盖主动确认的名单，排除后终止',async()=>{
 const {desk,run,send}=rig({browser:{getRelation:async()=>({state:'pending'})}})
 await run()
 await run('send',send(['A']))
 await run('return',{ids:['A'],watch:true})
 assert.deepEqual([...desk.watch.ids],['A'])
 await run('send',send(['B']))
 assert.deepEqual([...desk.watch.ids],['A'])
 await desk.route('exclude',{id:'A'})
 assert.equal(desk.current().watching,false)
 assert.deepEqual(desk.waiting().map(job=>job.person.uid),['B'])
})
test('多条链接部分失败时保留成功作品和可追溯的错误信息',async()=>{
 const {run}=rig({browser:{readVideo:async(_,entry)=>{
  const id=currentVideoId(entry.url)
  if(id==='123')throw Error('作品不可见')
  return video(id)
 }}})
 const result=await run('link-queue',{links:url+' https://www.douyin.com/note/456'})
 assert.equal(result.outcome.state,'done')
 assert.equal(result.linkQueue[0].detail,'作品不可见')
 assert.deepEqual(result.linkQueue.map(item=>item.status),['failed','done'])
 assert.equal(result.candidates[0].sources[0].id,'456')
})

test('泛模型标题下识别自建中转与合作邀约，求站及使用感受不能作为经营证据',()=>{
 const title='最近 GPT 和 Claude 的输出质量如何'
 const cases=[
  ['我们家中转是自建的，对外开放注册','confirmed'],
  ['我们是中转，欢迎测试','confirmed'],
  ['自己搭建了号池，主要供企业','possible'],
  ['自家号池，模型可测试','possible'],
  ['自建了一个中转，给课题组和同门用','possible'],
  ['我家做 Claude，接企业或下游，可开票看号池','possible'],
  ['求一个稳定的中转站',undefined],
  ['我用的满血的，稳得很',undefined],
  ['我有个中转站，去测了指纹结果是另一个模型',undefined],
  ['我的中转偶尔会切到旧版本',undefined],
  ['我的中转有时候会切到另一个模型',undefined],
  ['有没有免费试用的中转站',undefined],
  ['你自己搭号池也会切换',undefined],
  ['我用的就是自建的中转站',undefined],
  ['朋友搭的中转站手感还行',undefined],
  ['还在用自建的中转站吗',undefined],
  ['能发地址吗',undefined],
  ['我有',undefined],
  ['1.2倍率',undefined]
 ]
 for(const [text,expected] of cases)assert.equal(signalFor({text,title})?.level,expected,text)
})
test('报价、转介和重复推广单列，减小相同文案造成的误判',()=>{
 const same='我们家中转是自建的，刚上线就支持自助充值和查询额度了'
 const participants=[operator('a',same),operator('b',same),operator('c','我现在用的多上游，需要说一声'),operator('d','我有满血，1.3倍率')]
 const hits=localOperators(mergePeople([video('1',participants)]))
 assert.equal(hits.length,4)
 assert(hits.every(p=>p.level==='clue'))
 assert.equal(hits.find(p=>p.uid==='a').sameText,2)
})
test('零命中可按原文查看评论并手动加入，不自动勾选、关注或发信',async()=>{
 const {desk,run,calls}=rig({browser:{readVideo:async()=>video('1',Array.from({length:30},(_,i)=>operator(String(i),'普通评论 '+i)))}})
 const {revision,candidates}=await run()
 assert.equal(candidates.length,0)
 const sample=await desk.route('comments',{revision,query:'普通',page:0})
 assert.equal(sample.total,30)
 assert.equal(sample.rows.length,25)
 assert.equal((await desk.route('comments',{revision,page:1})).rows.length,5)
 assert.equal((await desk.route('comments',{revision,query:'普通评论 29'})).total,1)
 assert.equal((await desk.route('comments',{revision,videoId:'other'})).total,0)
 await assert.rejects(desk.route('include-comment',{revision,id:'29',index:1}))
 await assert.rejects(desk.route('include-comment',{revision:'other',id:'29',index:0}))
 await desk.route('include-comment',{revision,id:'29',index:0})
 await desk.route('include-comment',{revision,id:'29',index:0})
 assert.equal(desk.current().candidates.length,1)
 assert.equal(desk.current().candidates[0].evidence,'普通评论 29')
 assert.equal(desk.current().queue.length,0)
 assert.deepEqual(calls,['identity'])
})
test('追加作品复用已读数据，任务中逐步显示去重线索，未完成时不能执行',async()=>{
 let first
 const {desk,run,send,calls}=rig()
 first=await run()
 assert.equal(first.canAppend,true)
 desk.browser.readVideo=async(_,entry,dm,monitor,{onRows})=>{
  assert.equal(entry.url,'https://www.douyin.com/video/456')
  onRows([operator('A'),operator('D')],title)
  assert.equal(desk.current().readProgress.people,4)
  assert.equal(desk.current().readProgress.matched,4)
  await assert.rejects(desk.route('send',send()))
  return video('456',[operator('A'),operator('D')])
 }
 const result=await run('link-queue',{append:true,revision:first.revision,links:'https://www.douyin.com/video/456'})
 assert.equal(result.candidates.length,4)
 assert.equal(result.videos.length,2)
 assert.equal(result.readProgress,undefined)
 assert.deepEqual(calls,['identity','video','identity'])
 await assert.rejects(desk.route('link-queue',{append:true,revision:first.revision,links:url}),/变化/)
})

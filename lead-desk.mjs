import {randomUUID} from 'node:crypto'
import {readFileSync,renameSync,writeFileSync} from 'node:fs'
import {pageNotice,rest} from './reading.mjs'
import {createAssist} from './ai.mjs'
import {localOperators,signalFor} from './local-rules.mjs'
import {mergePeople,isSelf,evidenceMatches} from './operator-screen.mjs'
export {mergePeople} from './operator-screen.mjs'
import {videoTabs,videoInput,videoLinkQueue,keywordsFor,loadVideoEntries,readAccount,readVideo,readCurrentVideo,currentVideoId,openProfile,getRelation,waitForRelation,followLead,sendLead} from './lead-browser.mjs'

const home='https://www.douyin.com/'
const pending=new Set(['waiting_return','waiting_follow'])
const gateTypes=new Set(['verification','login','restricted'])
const deliverySummary=[
 ['已发',['sent']],['等回关',['waiting_return','waiting_follow']],['未提交',['retry_dm','following']],
 ['待核对',['review','follow_attempt','send_attempt']],['不可触达',['unavailable']]
]
const readJson=file=>{
 if(!file)return {}
 try{return JSON.parse(readFileSync(file,'utf8'))}
 catch(error){if(error.code==='ENOENT')return {};throw error}
}
const saveJson=(file,value)=>{
 writeFileSync(file+'.tmp',JSON.stringify(value),'utf8')
 renameSync(file+'.tmp',file)
}

const summary=({id,title,kind,read,readState,replyRead,missedReplies})=>({id,title,kind,read,readState,replyRead,missedReplies})
const messageFor=error=>{
 const text=String(error?.message||'任务未完成')
 if(/Target .*closed|context .*closed|page .*closed/.test(text))return '抖音窗口已关闭，请重新打开后重试'
 if(/net::ERR_|Navigation timeout|page.goto: Timeout/.test(text))return '无法打开抖音页面，请检查网络后重试'
 return text.split('\n')[0].slice(0,220)
}

export class LeadDesk{
 constructor({load,file,legacyFile,inspect=pageNotice,assistant=createAssist,browser={},delay=rest,watchInterval=15*60*1000}){
  Object.assign(this,{load,file,legacyFile,inspect,assistant,delay,browser:
   {videoTabs,videoInput,videoLinkQueue,loadVideoEntries,readAccount,readVideo,readCurrentVideo,currentVideoId,openProfile,getRelation,waitForRelation,followLead,sendLead,...browser}})
  this.watchInterval=watchInterval
  const saved=readJson(file)
  this.account=saved.account||null
  this.records=Object.assign(Object.create(null),saved.records)
  this.excluded=Object.assign(Object.create(null),saved.excluded)
  for(const record of Object.values(this.records)){
   if(record.status==='review'&&record.detail==='未核实目标会话或输入框'){
    record.status='retry_dm'
    record.detail='上次停在会话核验，未提交私信。已更新会话标题识别。'
   }
   if(record.status==='following'){
    record.status='retry_dm'
    record.detail='已关注，任务在提交私信前中断'
   }else if(['follow_attempt','send_attempt'].includes(record.status)){
    record.status='review'
    record.detail='上次操作中断，请先人工核对关注或会话记录'
   }
  }
  const preview=this.account&&saved.lastPreview
  this.candidates=Array.isArray(preview?.candidates)?preview.candidates.filter(p=>
   p.sources?.some(source=>source.role!=='作者'&&source.text?.includes(p.evidence))):[]
  this.videos=Array.isArray(preview?.videos)?preview.videos:[]
  this.lastPreview=preview||null
  this.revision=preview?.revision||randomUUID()
  this.status=this.candidates.length?'已恢复上次筛选结果':''
  this.outcome=null
 }
 current(){
  const {account,videos,status,task,pause,records,browserPage}=this
  const candidates=this.candidates.filter(person=>!this.isExcluded(person.uid)&&!isSelf(person,account))
  const excluded=Object.values(this.excluded).sort((a,b)=>b.updated-a.updated)
  const legacy=readJson(this.legacyFile)
  const history=Object.fromEntries(candidates.filter(person=>this.legacyContact(person.uid,legacy)).map(person=>[person.uid,'旧版有私信记录']))
  const queue=Object.values(records).map(({person:{uid,name,avatar},message,status,detail,updated})=>({person:{uid,name,avatar},message,status,detail,updated}))
  const linkQueue=this.linkBatch?.items||(this.analysis?.fromTab?[]:this.lastPreview?.items||[])
  return {
   account,candidates,videos,status,task:task?.kind,taskId:task?.id,phase:task?.phase,delivery:task?.delivery,
   outcome:this.outcome,revision:this.revision,method:this.lastPreview?.method,
   analysisId:this.analysis?.id,analysisVideos:this.analysis?.videos||[],
   analysisScope:this.lastPreview?.scope||'',resumeAI:this.analysis?.resume||null,
   aiSummary:this.lastPreview?.aiSummary,
   readProgress:task?.readProgress,canAppend:!task&&!!this.linkBatch?.videos.length&&this.linkBatch.videos.length===this.lastPreview?.videos?.length&&!linkQueue.some(item=>item.status==='queued'),
   resultVideos:this.lastPreview?.videos||[],scanned:this.lastPreview?.scanned,verified:!!this.verifiedPage&&!this.verifiedPage.isClosed(),
   pause:pause?.view||null,history,queue,linkQueue,excluded,
   canResumeLinks:!task&&!!this.linkBatch&&linkQueue.some(item=>item.status==='queued'),
   watching:!!this.watch&&queue.some(item=>this.watch.ids.has(item.person.uid)&&!this.isExcluded(item.person.uid)&&pending.has(item.status)),
   browserOpen:!!browserPage&&!browserPage.isClosed(),
   analysisReady:!!this.analysis?.people.length,modelProgress:this.modelProgress||null
  }
 }
 check(task){
  if(task!==this.task||task.controller.signal.aborted)throw Error('任务已停止')
 }
 model(config,task){
  return this.assistant(config,{signal:task.controller.signal})
 }
 store(){
  if(this.file)saveJson(this.file,{account:this.account,records:this.records,lastPreview:this.lastPreview,excluded:this.excluded})
 }

 legacyContact(uid,legacy){
  const account=this.account
  return [account?.id,account?.uid,account?.publicId,account?.publicId&&'douyin:'+account.publicId]
   .some(id=>id&&legacy[id+':dm:'+uid])
 }
 isExcluded(id){
  return typeof id==='string'&&Object.hasOwn(this.excluded,id)
 }

 setExcluded(id,excluded){
  if(typeof id!=='string'||!id)throw Error('目标账号无效')
  const saved=this.excluded[id]
  if(excluded){
   if(saved)return {}
   const person=this.candidates.find(item=>item.uid===id)||this.records[id]?.person
   if(!person)throw Error('这名目标已不在当前候选或跟进记录中')
   this.excluded[id]={uid:id,name:person.name,updated:Date.now()}
   this.watch?.ids.delete(id)
   if(!this.task)this.status='已排除 '+person.name
  }else{
   if(!saved)return {}
   delete this.excluded[id]
   if(!this.task)this.status='已恢复 '+saved.name
  }
  this.store()
  this.scheduleWatch()
  return {}
 }
 update(person,message,status,detail){
  const updated=Date.now()
  const record={person,message,status,detail,updated,nextCheck:pending.has(status)?updated+this.watchInterval:undefined}
  this.records[person.uid]=record
  this.store()
 }
 async getPage({preserveVideo=false}={}){
  const modules=await this.load()
  if(!this.browserPage||this.browserPage.isClosed()){
   this.browserPage=await modules.mcp.getPage()
   this.verifiedPage=null
  }
  // Keep a manually selected clip and its comment position intact when
  // following people. Reuse the interaction tab on subsequent deliveries.
  if(preserveVideo&&currentVideoId(this.browserPage.url?.())){
   this.browserPage=await this.browserPage.context().newPage()
   this.verifiedPage=null
  }
  return {page:this.browserPage,modules}
 }
 begin(kind,config,work,phase="account"){
  if(this.task)throw Error('先完成、继续或停止当前任务')
  const task={kind,phase,id:randomUUID(),controller:new AbortController(),model:null,riskCache:new Map(),identityCheck:false}
  if(config)task.model=this.model(config,task)
  this.task=task
  this.modelProgress=null
  this.outcome=null
  this.status='正在准备'+kind
  task.finished=Promise.resolve().then(()=>work(task)).then(()=>{
   this.check(task)
   this.outcome={id:task.id,kind,phase,state:'done',delivery:task.delivery}
  }).catch(error=>{
   const stopped=task.controller.signal.aborted
   this.status=stopped?(phase==='delivery'?'已停止，已提交的操作请在联系记录中核对':'任务已停止'):messageFor(error)
   this.outcome={id:task.id,kind,phase,state:stopped?'stopped':'error',delivery:task.delivery}
  }).finally(()=>{
   if(this.task===task){
    this.task=null
    this.pause=null
    let changed=false
    for(const record of Object.values(this.records)){
     if(record.status==='following'){
      record.status='retry_dm'
      record.detail='已关注，任务在提交私信前中断'
     }else if(['follow_attempt','send_attempt'].includes(record.status)){
      record.status='review'
      record.detail='提交后任务中断，请先人工核对实际结果'
     }else continue
     changed=true
    }
    if(changed)this.store()
    this.scheduleWatch()
   }
  })
  return {started:true,id:task.id}
 }
 async classify(notice,task,announce=true){
  if(!notice||!gateTypes.has(notice.kind))return null
  const key=JSON.stringify([notice.kind,notice.source,notice.text])
  if(!task.riskCache.has(key)){
   let opinion
   if(task.model){
    if(announce)this.status='智能体正在判断页面提示'
    opinion=await task.model.reviewRisk(notice).catch(()=>null)
   }
   this.check(task)
   task.riskCache.set(key,opinion||null)
  }
  const opinion=task.riskCache.get(key)
  if(!notice.hard&&opinion?.verdict==='benign')return null
  return {...notice,opinion}
 }
 async monitor(page,task){
  this.check(task)
  const notice=await this.inspect(page)
  if(!notice||!gateTypes.has(notice.kind))return
  const risk=notice.hard?notice:await this.classify(notice,task)
  if(!risk)return
  this.check(task)
  const controller=task.controller
  this.status='已暂停，等待你在独立浏览器处理'
  const waiting=new Promise((resolve,reject)=>{
   const stop=()=>reject(Error('任务已停止'))
   controller.signal.addEventListener('abort',stop,{once:true})
   this.pause={
    page,view:{id:randomUUID(),...risk},
    resolve:()=>{
     controller.signal.removeEventListener('abort',stop)
     resolve()
    }
   }
   page.bringToFront().catch(()=>{})
  })
  const activePause=this.pause
  if(notice.hard&&task.model)this.classify(notice,task,false).then(result=>{
   if(this.pause===activePause&&result?.opinion)activePause.view.opinion=result.opinion
  }).catch(()=>{})
  await waiting
  this.check(task)
  task.identityCheck=true
 }
 async resume(id){
  const pause=this.pause,task=this.task,page=pause?.page
  if(!pause||pause.view.id!==id||!task)throw Error('当前没有对应的暂停任务')
  if(pause.checking)throw Error('正在检查当前页面')
  if(!page||page.isClosed())throw Error('专用浏览器已关闭，请停止并重新打开')
  pause.checking=true
  try{
   const notice=await this.inspect(page)
   const current=notice?.hard&&gateTypes.has(notice.kind)?notice:await this.classify(notice,task,false)
   if(current){
    pause.view={...current,id,opinion:current.opinion||pause.view.opinion}
    throw Error('页面仍显示'+current.text)
   }
   this.check(task)
   if(this.pause!==pause)throw Error('当前任务已改变')
   this.pause=null
   this.status='已收到确认，正在继续原任务'
   pause.resolve()
  }finally{pause.checking=false}
 }
 stop(){
  if(this.task){this.task.controller.abort();this.status='正在停止任务'}
  else if(this.watch)this.status='已停止后台回关检查，记录已保留'
  this.watch=null
  clearTimeout(this.watchTimer)
  return {}
 }
 waiting(onlyDue=false){
  return Object.values(this.records)
   .filter(record=>!this.isExcluded(record.person.uid)&&pending.has(record.status)&&(!onlyDue||(record.nextCheck||0)<=Date.now()))
   .sort((a,b)=>(a.nextCheck||0)-(b.nextCheck||0))
 }
 scheduleWatch(){
  clearTimeout(this.watchTimer)
  if(!this.watch||this.task)return
  const next=this.waiting().find(job=>this.watch.ids.has(job.person.uid))
  if(!next){this.watch=null;return}
  this.watchTimer=setTimeout(()=>{
   if(this.task||!this.watch)return
   if(!this.browserPage||this.browserPage.isClosed()){
    this.watch=null
    this.status='专用浏览器已关闭，等待回关的记录已保留'
    return
   }
   const jobs=this.waiting(true).filter(job=>this.watch.ids.has(job.person.uid)).slice(0,10)
   if(!jobs.length){this.scheduleWatch();return}
   this.begin('后台检查回关',this.watch.ai,async task=>{
    try{await this.run(jobs,task,true)}
    catch(error){this.watch=null;throw error}
   },'delivery')
  },Math.max(500,(next.nextCheck||Date.now())-Date.now()))
  this.watchTimer.unref()
 }
 async identity(page,task){
  this.check(task)
  this.verifiedPage=null
  this.status='正在核验抖音账号'
  const monitor=()=>this.monitor(page,task)
  let current
  do{
   task.identityCheck=false
   try{current=await this.browser.readAccount(page,monitor)}
   catch(error){
    this.check(task)
    if(!task.identityCheck)throw error
   }
   this.check(task)
  }while(task.identityCheck)
  const saved=this.account
  if(!current?.id||!current.name)throw Error('没有读到登录账号，请先登录抖音')
  if(saved&&!this.sameAccount(current))throw Error('当前账号与绑定的「'+saved.name+'」不一致，请切回原账号')
  // Keep the original account key for existing records, even if Douyin
  // redirects /user/self to its canonical profile on this visit.
  this.account={...current,id:saved?.id||current.id,uid:current.uid||saved?.uid,publicId:current.publicId||saved?.publicId}
  this.verifiedPage=this.browserPage
  this.store()
  return this.account
 }
 sameAccount(current){
  const saved=this.account
  if(saved.uid&&current.uid)return saved.uid===current.uid
  const publicId=saved.publicId||(saved.id.startsWith('douyin:')?saved.id.slice(7):null)
  return saved.id===current.id||!!(publicId&&current.publicId===publicId)
 }
 async verifyInTab(page,task){
  this.check(task)
  const tab=await page.context().newPage()
  try{return await this.identity(tab,task)}
  finally{
   await tab.close().catch(()=>{})
   await page.bringToFront().catch(()=>{})
  }
 }
 async checkAfterPause(page,task){
  if(!task.identityCheck)return
  try{await this.verifyInTab(page,task)}
  catch(error){
   task.identityCheck=true
   throw error
  }
 }
 async open(task){
  const {page}=await this.getPage()
  this.check(task)
  if(!/^https:\/\/www\.douyin\.com\//.test(page.url()))
   await page.goto(home,{waitUntil:'domcontentloaded',timeout:25000})
  await page.bringToFront()
  this.status=this.verifiedPage?'抖音窗口已打开':'请在专用窗口登录抖音，筛选时会自动核验账号'
 }
 async tabs(){
  if(!this.browserPage||this.browserPage.isClosed())return []
  const tabs=await this.browser.videoTabs(this.browserPage.context())
  return tabs.map(({id,title,kind,visible})=>({id,title,kind,visible}))
 }
 async readSearchVideos(body,task,{firstOnly=false}={}){
  const requested=this.browser.videoInput(body.input)
  const limit=firstOnly?1:body.limit
  const {page,modules}=await this.getPage()
  const monitor=()=>this.monitor(page,task)
  if(!firstOnly)await this.identity(page,task)
  this.candidates=[]
  this.videos=[]
  this.linkBatch=null
  this.preview=null
  this.analysis=null
  const inputs=requested.url?[requested]:keywordsFor(requested.query).map(query=>({query}))
  const videos=[]
  const seen=new Set()
  const completed=[]
  for(const input of inputs){
   this.check(task)
   const name=input.query||'视频链接'
   this.status='正在分别搜索 · '+name
   await monitor()
   const entries=await this.browser.loadVideoEntries(page,input,limit,modules.relevance,monitor)
   for(const entry of entries.slice(0,limit)){
    this.check(task)
    if(seen.has(entry.url))continue
    this.status='正在读取「'+name+'」的视频评论'
    const fullComments=body.commentScope==='all'
    let top=0,replies=0
    const progress=()=>{this.status='正在读取「'+name+'」 · 一级评论 '+top+' 条，楼中楼 '+replies+' 条'}
    const video=await this.browser.readVideo(page,entry,modules.dm,monitor,{
     scroll:!firstOnly,fullComments,includeReplies:fullComments,
     onCount:count=>{top=count;progress()},
     onReplies:count=>{replies=count;progress()}
    })
    this.check(task)
    seen.add(entry.url)
    if(videos.some(previous=>previous.id===video.id))continue
    videos.push(video)
    this.videos=videos.map(({id,title,read,readState,replyRead,missedReplies})=>({id,title,read,readState,replyRead,missedReplies}))
    if(firstOnly)this.preview={completed:[...completed],videos:videos.map(({id,title,read,readState,replyRead,missedReplies})=>({id,title,read,readState,replyRead,missedReplies})),people:mergePeople(videos,this.account)}
   }
   completed.push({name,found:entries.length>0})
   if(firstOnly)this.preview={completed:[...completed],videos:[...this.videos],people:mergePeople(videos,this.account)}
  }
  return {videos,completed}
 }
 async first(body,task){
  const {videos,completed}=await this.readSearchVideos(body,task,{firstOnly:true})
  await this.browserPage.bringToFront().catch(()=>{})
  this.status='已逐词搜索 '+completed.length+' 次，读取 '+videos.length+' 条视频'
 }
 saveAnalysis(people){
  this.analysis=people.length?{id:randomUUID(),people,videos:[...this.videos],accountId:this.account?.id??null}:null
 }

 async judge(people,examples,task,label){
  this.check(task)
  const eligible=people.filter(person=>!this.isExcluded(person.uid)&&!isSelf(person,this.account))
  this.status=label+' · '+eligible.length+' 位用户'
  this.modelProgress=null
  if(!eligible.length)return []
  if(!task.model)return localOperators(eligible)
  const snapshot=this.analysis
  const scope=task.scope||''
  const completed=snapshot?.resume?.scope===scope&&snapshot.cache?snapshot.cache:new Map()
  if(snapshot){
   snapshot.cache=completed
   snapshot.resume=null
  }
  let last
  try{
   const matches=await task.model.operators(eligible,examples,eligible.length,{
    concurrency:2,completed,
    onProgress:progress=>{
     last=progress
     if(task===this.task&&!task.controller.signal.aborted)this.modelProgress={...progress,label}
    }
   })
   this.check(task)
   const results=evidenceMatches(eligible,matches)
   task.aiSummary={selected:results.length,
    rejected:last?.rejected||0,reused:last?.reused||0,total:last?.total||0}
   if(snapshot)delete snapshot.cache
   return results
  }catch(error){
   if(snapshot&&last?.done)snapshot.resume={scope,done:last.done,total:last.total}
   else if(snapshot)delete snapshot.cache
   throw error
  }finally{
   if(task===this.task)this.modelProgress=null
  }
 }

 async retryAnalysis(body,task,snapshot){
  task.scope=body.videoId||''
  const people=task.scope?snapshot.people.flatMap(person=>{
   const sources=person.sources.filter(s=>s.id===task.scope)
   return sources.length?[{...person,sources}]:[]
  }):snapshot.people
  const result=await this.judge(people,body.examples,task,'重新筛选已读评论')
  this.check(task)
  this.videos=snapshot.videos
  this.finishAnalysis(result,'已重新判断本次评论',people.length)
 }

 finishAnalysis(candidates,label,scanned=this.analysis?.people.length||0){
  const scope=this.task.scope||''
  const videos=scope?this.videos.filter(video=>video.id===scope):this.videos
  this.candidates=candidates
  this.revision=randomUUID()
  this.lastPreview={revision:this.revision,candidates,videos,scope,method:this.task.model?'ai':'local',
   scanned,aiSummary:this.task.aiSummary,items:this.linkBatch?.items.filter(item=>!scope||item.id===scope).map(item=>({...item}))||[]}
  if(this.analysis){
   this.analysis.resume=null
   delete this.analysis.cache
  }
  this.store()
  const eligible=candidates.filter(person=>!this.isExcluded(person.uid))
  const confirmed=eligible.filter(person=>person.level==='confirmed').length
  const clues=eligible.filter(person=>person.level==='clue').length
  const possible=eligible.length-confirmed-clues
  this.status=label+' · 明确 '+confirmed+' 人，疑似 '+possible+' 人'+(clues?'，其他线索 '+clues+' 人':'')
 }

 // Progress is intentionally separate from the approved, sendable list.
 // Accumulate one signal per commenter; only publish identities at completion.
 previewRows(task){
  const people=new Set(),hits=new Map()
  const collect=(rows,title)=>{
   for(const row of rows){
    if(isSelf(row,this.account)||this.isExcluded(row.uid))continue
    people.add(row.uid)
    if(task.model)continue
    const signal=signalFor({...row,title},row.name)
    if(signal&&(!hits.has(row.uid)||signal.weight>hits.get(row.uid).weight)){
     hits.set(row.uid,{kind:signal.kind,text:row.text.slice(0,100),weight:signal.weight})
    }
   }
   task.readProgress={people:people.size,matched:task.model?null:hits.size,
    samples:[...hits.values()].sort((a,b)=>b.weight-a.weight).slice(0,4)}
  }
  return collect
 }
 async runLinkQueue(batch,examples,task){
  this.linkBatch=batch
  this.videos=batch.videos.map(summary)
  this.analysis=null
  const seen=new Set(batch.videos.map(video=>video.id))
  try{
   const {page,modules}=await this.getPage({preserveVideo:!!batch.append})
   const monitor=async()=>{await this.monitor(page,task);await this.checkAfterPause(page,task)}
   await this.identity(page,task)
   const onRows=this.previewRows(task)
   for(const video of batch.videos)onRows(video.output,video.title)
   for(const item of batch.items){
    if(item.status!=='queued')continue
    this.check(task)
    item.status='reading'
    item.read=0
    item.replyRead=0
    item.detail=''
    const progress=()=>{
     this.status='读取视频 '+item.number+' / '+batch.items.length+' · 一级 '+item.read+' 条，楼中楼 '+item.replyRead+' 条'
    }
    progress()
    try{
     await monitor()
     const video=await this.browser.readVideo(page,{url:item.url,text:''},modules.dm,monitor,{
      scroll:false,fullComments:batch.fullComments,includeReplies:true,onRows,
      skipVideo:id=>seen.has(id),
      onCount:read=>{item.read=read;progress()},
      onReplies:read=>{item.replyRead=read;progress()}
     })
     this.check(task)
     if(video.duplicate||seen.has(video.id)){
      item.status='duplicate'
      item.detail='这条作品已经读过'
      continue
     }
     const {id,title,read,readState,replyRead,missedReplies}=video
     item.id=id
     item.title=title
     item.read=read
     item.replyRead=replyRead||0
     item.status=read||replyRead?'done':'empty'
     item.detail=missedReplies?'有 '+missedReplies+' 处回复未确认加载':item.status==='empty'?'页面未提供可读取的评论':''
     batch.videos.push(video)
     this.videos.push(summary(video))
     seen.add(id)
    }catch(error){
     this.check(task)
     if(task.identityCheck||page.isClosed())throw error
     await monitor()
     item.status='failed'
     item.detail=messageFor(error).slice(0,170)
    }finally{
     if(item.status==='reading'){
      item.status='queued'
      item.detail='上次未读完，续跑时从这条重新打开'
     }
    }
   }
  }finally{
   this.saveAnalysis(mergePeople(batch.videos,this.account))
  }
  this.check(task)
  if(!batch.videos.length)throw Error('未能读取所选作品，请检查链接和登录状态')
  const people=this.analysis?.people||[]
  const counts=[
   [batch.videos.length,'条作品已读取'],
   [batch.items.filter(item=>item.status==='duplicate').length,'条重复'],
   [batch.items.filter(item=>item.status==='failed').length,'条打不开']
  ].filter(([count])=>count).map(([count,label])=>count+' '+label)
  const label='读取完成'+(counts.length?' · '+counts.join('，'):'')
  if(!people.length){
   this.finishAnalysis([],label+'，没有可筛选的内容')
   return
  }
  const candidates=await this.judge(people,examples,task,'正在筛选站长')
  this.check(task)
  this.finishAnalysis(candidates,label)
 }

 async scan(body,task){
  const {videos,completed}=await this.readSearchVideos(body,task)
  const page=this.browserPage
  const monitor=()=>this.monitor(page,task)
  const people=mergePeople(videos,this.account)
  this.saveAnalysis(people)
  const first=await this.judge(people,body.examples,task,'智能体正在筛选站长')
  this.check(task)
  const matched=new Set(first.map(person=>person.uid))
  const unreviewed=people.filter(person=>!matched.has(person.uid)&&!this.isExcluded(person.uid))
  const other=unreviewed.sort((a,b)=>b.sources.length-a.sources.length)
  const profiles=[...first,...other.slice(0,6)].slice(0,24)
  for(const [i,person] of profiles.entries()){
   if(i)await rest(3000,()=>this.check(task),monitor)
   this.status='正在核对主页资料 '+(i+1)+' / '+profiles.length
   try{Object.assign(person,await this.browser.openProfile(page,person,monitor))}
   catch(error){
    this.check(task)
    await monitor()
    person.profileMissing=true
   }
  }
  const enriched=new Map(profiles.map(person=>[person.uid,person]))
  this.saveAnalysis(people.map(person=>enriched.get(person.uid)||person))
  const verify=profiles.filter(person=>person.bio)
  const verifyIds=new Set(verify.map(person=>person.uid))
  const revised=verify.length?await this.judge(verify,body.examples,task,'智能体正在核对主页简介'):[]
  this.check(task)
  const candidates=[...first.filter(person=>!verifyIds.has(person.uid)),...revised]
  candidates.sort((a,b)=>Number(b.level==='confirmed')-Number(a.level==='confirmed'))
  this.finishAnalysis(candidates.slice(0,24),'已分别搜索 '+completed.length+' 次')
 }
 async scanCurrent(body,task){
  if(!this.browserPage||this.browserPage.isClosed())throw Error('请先在专用抖音窗口打开视频')
  const {page:anchor,modules}=await this.getPage()
  const tabs=await this.browser.videoTabs(anchor.context())
  const tab=body.videoId?tabs.find(item=>item.id===body.videoId):
   tabs.length===1?tabs[0]:tabs.filter(item=>item.visible).length===1?tabs.find(item=>item.visible):null
  if(!tab)throw Error('请在抖音窗口打开作品，刷新后选定要读取的视频')
  const {page,id}=tab
  this.browserPage=page
  await this.verifyInTab(page,task)
  if(currentVideoId(page.url())!==id)throw Error('视频已切换，请刷新后重新选择')
  this.analysis=null
  this.linkBatch=null
  const fullComments=body.commentScope!=='loaded'
  let top=0,replies=0
  const progress=()=>{this.status='正在读取当前视频 · 一级评论 '+top+' 条，回复 '+replies+' 条'}
  const monitor=async()=>{await this.monitor(page,task);await this.checkAfterPause(page,task)}
  progress()
  const video=await this.browser.readCurrentVideo(page,modules.dm,monitor,{
   expectedId:id,openComments:true,fullComments,includeReplies:true,onRows:this.previewRows(task),
   onCount:count=>{top=count;progress()},
   onReplies:count=>{replies=count;progress()}
  })
  this.check(task)
  if(video.id!==id)throw Error('视频已切换，请刷新后重新选择')
  this.videos=[summary(video)]
  const people=mergePeople([video],this.account)
  this.saveAnalysis(people)
  if(this.analysis)this.analysis.fromTab=true
  const candidates=await this.judge(people,body.examples,task,'正在筛选当前视频')
  this.check(task)
  this.finishAnalysis(candidates,people.length?'当前视频筛选完成':'未读到其他用户的评论，请检查评论区')
 }
 selected(body){
  if(!this.account||this.account.id!==body.accountId||body.revision!==this.revision)throw Error('名单或账号已更新，请重新勾选')
  const text=typeof body.message==='string'?body.message.trim():''
  if(!text||text.length>300||/[\r\n]/.test(text))throw Error('请输入 1–300 字的单行私信文案')
  if(!Array.isArray(body.ids)||!body.ids.length)throw Error('请至少选择一位候选人')
  const ids=[...new Set(body.ids)]
  if(ids.length!==body.ids.length)throw Error('名单中有重复对象')
  const legacy=readJson(this.legacyFile)
  const candidates=new Map(this.candidates.map(person=>[person.uid,person]))
  return ids.map(id=>{
   if(this.isExcluded(id))throw Error('所选目标已被排除，候选名单已更新')
   const person=candidates.get(id)
   if(!person||isSelf(person,this.account)||this.records[id]||this.legacyContact(id,legacy))throw Error('名单已变化，或所选对象已有联系记录')
   const message=text.replaceAll('{昵称}',()=>person.name.replace(/[\r\n]/g,' ').trim())
   if(message.length>300)throw Error('替换「'+person.name+'」的昵称后超过 300 字，请缩短文案')
   return {person,message}
  })
 }
 async run(jobs,task,isPending,{skipFollow=false}={}){
  task.delivery={total:jobs.length,done:0,ids:jobs.map(job=>job.person.uid)}
  const {page}=await this.getPage({preserveVideo:true})
  const monitor=async()=>{await this.monitor(page,task);await this.checkAfterPause(page,task)}
  await this.identity(page,task)
  for(const [index,job] of jobs.entries()){
   task.delivery.done=index
   this.check(task)
   const {person,message}=job
   if(this.isExcluded(person.uid))continue
   if(index){
    await this.delay(10000,()=>this.check(task),monitor)
    await this.identity(page,task)
   }
   if(isSelf(person,this.account)||this.legacyContact(person.uid,readJson(this.legacyFile)))throw Error('目标为当前账号或已有私信记录，已停止')
   if(this.isExcluded(person.uid))continue
   const label=person.name+' · '+(index+1)+' / '+jobs.length
   this.status=(isPending?'正在检查回关 ':'正在核对 ')+label
   let committed=false
   const beforeAction=kind=>{
    this.check(task)
    if(task.identityCheck)throw Error('暂停恢复后，当前操作需重新核验')
    if(this.isExcluded(person.uid))throw Error('目标已被排除')
    this.status=(kind==='关注'?'正在关注 ':'正在发送私信 ')+label
    this.update(person,message,kind==='关注'?'follow_attempt':'send_attempt','已进入'+kind+'提交阶段')
    committed=true
   }
   try{
    const profile=await this.browser.openProfile(page,person,monitor)
    this.check(task)
    let target={...person,name:profile.name,publicId:profile.publicId}
    if(isSelf(target,this.account))throw Error('目标为当前账号，已跳过')
    let relation=(await this.browser.getRelation(page)).state
    if((skipFollow||isPending)&&relation==='unknown')relation=(await this.browser.waitForRelation(page,monitor)).state
    if(this.isExcluded(person.uid))continue
    if(isPending&&relation!=='mutual'){
     const record=this.records[person.uid]
     this.update(person,message,record.status,'已检查，尚未看到回关')
     continue
    }
    if(!isPending&&!skipFollow&&!['following','mutual','pending'].includes(relation))relation=await this.browser.followLead(page,target,monitor,()=>beforeAction('关注'))
    if(relation==='pending'){
     this.update(target,message,'waiting_follow','关注申请已提交，等待对方确认并回关')
     continue
    }
    if(!['following','mutual'].includes(relation))throw Error('没有可核实的已关注状态')
    if(this.isExcluded(person.uid)){
     if(committed)this.update(target,message,'retry_dm','已确认关注，排除后未提交私信')
     continue
    }
    this.update(target,message,'following','已确认关注，准备尝试首条私信')
    committed=false
    this.status='正在核实私信会话 · '+label
    const submit=()=>{
     this.check(task)
     return this.browser.sendLead(page,target,message,monitor,()=>beforeAction('私信'))
    }
    let attempt=1
    let result=await submit()
    while(result.status==='retry_dm'&&!committed&&attempt<3&&!this.isExcluded(person.uid)){
     this.status='准备第 '+(attempt+1)+' / 3 次私信尝试 · '+label
     await this.delay(2500,()=>this.check(task),monitor)
     if(this.isExcluded(person.uid))break
     const profile=await this.browser.openProfile(page,target,monitor)
     target={...target,name:profile.name}
     relation=(await this.browser.waitForRelation(page,monitor)).state
     if(isPending&&relation!=='mutual'){
      result={status:job.status,detail:'重新核对时未确认回关，未提交私信'}
      break
     }
     if(this.isExcluded(person.uid))break
     if(!['following','mutual'].includes(relation)){
      result={status:'retry_dm',detail:'重试前未重新核实关注状态，未提交私信'}
      break
     }
     attempt++
     result=await submit()
    }
    const status=committed&&['retry_dm','waiting_return'].includes(result.status)?'review':result.status
    const attempts=attempt>1?'（本次尝试 '+attempt+' 次）':''
    this.update(target,message,status,result.detail+attempts)
   }catch(error){
    this.check(task)
    if(task.identityCheck||page.isClosed())throw error
    await monitor()
    if(!committed&&this.isExcluded(person.uid)){
     if(this.records[person.uid]?.status==='following')this.update(person,message,'retry_dm','已确认关注，排除后未提交私信')
     continue
    }
    const state=committed?'review':this.records[person.uid]?.status==='following'?'retry_dm':job.status||'review'
    this.update(person,message,state,(committed?'已进入提交步骤。':'未提交。')+messageFor(error).slice(0,160))
   }
  }
  task.delivery.done=jobs.length
  const outcomes=jobs.map(job=>this.records[job.person.uid]?.status)
  const totals=deliverySummary.flatMap(([label,states])=>{
   const count=outcomes.filter(status=>states.includes(status)).length
   return count?[label+' '+count+' 人']:[]
  })
  const done=isPending?'回关检查结束':skipFollow?'首条私信重试结束':'联系完成'
  this.status=done+(totals.length?' · '+totals.join('，'):'')
 }
 // Read-only search uses the in-memory analysis. Raw non-matches are
 // never added to the polling payload or saved to disk.
 reviewComments(body){
  const snapshot=this.analysis
  if(this.task||!snapshot||snapshot.accountId!==this.account?.id||body.revision!==this.revision)
   throw Error('这批评论已变化，请关闭后重新打开')
  const query=String(body.query||'').trim().normalize('NFKC').toLowerCase().slice(0,100)
  const activeScope=this.lastPreview?.scope||''
  if(activeScope&&body.videoId&&activeScope!==body.videoId)throw Error('请先切换筛选作品')
  const videoId=activeScope||body.videoId||''
  const page=Number.isSafeInteger(body.page)&&body.page>=0?body.page:0
  const size=25,rows=[]
  const levels=new Map(this.candidates.map(person=>[person.uid,person.level]))
  const legacy=readJson(this.legacyFile)
  let total=0
  for(const person of snapshot.people){
   if(this.isExcluded(person.uid)||isSelf(person,this.account))continue
   for(const [index,source] of person.sources.entries()){
    if(videoId&&source.id!==videoId)continue
    if(query&&![person.name,source.text].some(str=>str.normalize('NFKC').toLowerCase().includes(query)))continue
    const offset=total++
    if(offset<page*size||rows.length>=size)continue
    rows.push({uid:person.uid,name:person.name,index,source,
     level:levels.get(person.uid),locked:!!this.records[person.uid]||this.legacyContact(person.uid,legacy)})
   }
  }
  return {rows,total,page,size}
 }
 includeComment(body){
  const snapshot=this.analysis
  const scope=this.lastPreview?.scope||''
  const videos=scope?snapshot?.videos.filter(v=>v.id===scope):snapshot?.videos
  if(this.task||!snapshot||snapshot.accountId!==this.account?.id||body.revision!==this.revision||
    this.lastPreview?.revision!==this.revision||videos.length!==this.lastPreview.videos.length||
    videos.some((video,i)=>video.id!==this.lastPreview.videos[i]?.id))
   throw Error('请先完成本次筛选，再从已读评论中加入候选')
  const person=snapshot.people.find(p=>p.uid===body.id)
  const source=Number.isSafeInteger(body.index)&&person?.sources[body.index]
  if(scope&&source?.id!==scope)throw Error('该评论不属于所选作品')
  if(!source||isSelf(person,this.account)||this.isExcluded(person.uid)||this.records[person.uid]||
    this.legacyContact(person.uid,readJson(this.legacyFile)))throw Error('该评论者不可加入候选')
  const prior=this.candidates.find(p=>p.uid===person.uid)
  if(prior&&prior.level!=='clue')return {added:false}
  const sources=scope?person.sources.filter(s=>s.id===scope):person.sources
  const candidate={...person,sources,sourceIndex:sources.indexOf(source),evidence:source.text,level:'possible',kind:'手动加入',
   reason:'从已读评论中手动加入，经营身份待核对',manual:true}
  this.candidates=this.candidates.filter(p=>p.uid!==person.uid)
  this.candidates.push(candidate)
  this.lastPreview={...this.lastPreview,candidates:this.candidates}
  this.store()
  return {added:true}
 }
 async route(route,body){
  if(route==='comments')return this.reviewComments(body)
  if(route==='include-comment')return this.includeComment(body)
  if(route==='state')return this.current()
  if(route==='tabs')return this.tabs()
  if(route==='verify')return this.begin('核验账号',null,async task=>{
   const {page}=await this.getPage()
   const account=await this.verifyInTab(page,task)
   this.status='已核验账号 · '+account.name
  })
  if(route==='resume'){await this.resume(body.id);return {}}
  if(route==='stop')return this.stop()
  if(route==='exclude'||route==='restore-target')return this.setExcluded(body.id,route==='exclude')
  if(route==='open')return this.begin('打开浏览器',null,task=>this.open(task))
  if(route==='current'){
   return this.begin('筛选当前视频',body.ai,task=>this.scanCurrent(body,task),'screen')
  }
  if(route==='retry-analysis'){
   const snapshot=this.analysis
   if(body.analysisId!=null&&body.analysisId!==snapshot?.id)throw Error('已读评论已更新，请重新确认筛选范围')
   if(body.videoId!=null&&typeof body.videoId!=='string')throw Error('作品编号无效')
   if(body.videoId&&!snapshot?.videos.some(v=>v.id===body.videoId))throw Error('这条作品已不在当前批次')
   if(body.ai&&snapshot?.videos.length>1&&typeof body.videoId!=='string')
    throw Error('请在读取详情中选择本次 AI 筛选范围')
   if(!snapshot?.people.length||snapshot.accountId!==(this.account?.id??null))
    throw Error('当前没有可复用的已读评论')
   return this.begin('重新筛选已读评论',body.ai,task=>this.retryAnalysis(body,task,snapshot),'screen')
  }
  if(route==='link-queue'){
   const items=this.browser.videoLinkQueue(body.links)
   if(!items.some(item=>item.status==='queued'))throw Error('没有能加入队列的抖音视频链接')
   const batch={items,videos:[],fullComments:body.commentScope!=='loaded'}
   if(body.append){
    const previous=this.linkBatch
    if(body.revision!==this.revision||!this.current().canAppend||
       previous.videos.some((v,i)=>v.id!==this.lastPreview.videos[i]?.id))
     throw Error('上次读取结果已经变化，请重新选择')
    batch.append=true
    batch.videos=[...previous.videos]
    const prior=previous.items.filter(item=>item.id)
    const existing=new Set(prior.map(item=>item.url))
    const fresh=items.filter(item=>!existing.has(item.url))
    if(!fresh.some(item=>item.status==='queued'))throw Error('这些链接已经读取过')
    batch.items=[...prior,...fresh].map((item,i)=>({...item,number:i+1}))
   }
   return this.begin('读取视频链接队列',body.ai,task=>this.runLinkQueue(batch,body.examples,task),'screen')
  }
  if(route==='resume-links'){
   const batch=this.linkBatch
   if(!batch?.items.some(item=>item.status==='queued'))throw Error('队列没有待处理的视频')
   return this.begin('继续视频链接队列',body.ai,task=>this.runLinkQueue(batch,body.examples,task),'screen')
  }
  if(route==='first-preview')return this.preview||{completed:[],videos:[],people:[]}
  if(route==='first'){
   this.browser.videoInput(body.input)
   return this.begin('读取每个关键词的第一条视频',null,task=>this.first(body,task))
  }
  if(route==='scan'){
   this.browser.videoInput(body.input)
   if(!Number.isInteger(body.limit)||body.limit<1||body.limit>5)throw Error('视频数量应在 1 到 5 之间')
   return this.begin('筛选站长',body.ai,task=>this.scan(body,task),'screen')
  }
  if(route==='resolve'){
   if(this.task)throw Error('请先等待当前任务完成')
   const record=this.records[body.id]
   if(record?.status!=='review')throw Error('该记录无需人工核对')
   if(body.result==='sent')this.update(record.person,record.message,'sent','你已在抖音会话中确认私信发出')
   else if(body.result==='waiting_return'){
    if(this.isExcluded(body.id))throw Error('目标已被排除')
    this.update(record.person,record.message,'waiting_return','你已确认关注成功、私信未发出，等待对方回关')
   }
   else if(body.result==='retry_dm'){
    if(this.isExcluded(body.id))throw Error('目标已被排除')
    this.update(record.person,record.message,'retry_dm','已人工确认关注成功、私信未提交')
   }
   else if(body.result==='untouched'){
    delete this.records[body.id]
    this.store()
   }
   else throw Error('请选择已核对的结果')
   return {}
  }
  if(route==='send'){
   const jobs=this.selected(body)
   return this.begin('关注并私信',null,task=>this.run(jobs,task,false),'delivery')
  }
  if(route==='retry-dm'||route==='retry-dm-batch'){
   const ids=route==='retry-dm'?[body.id]:body.ids
   if(!Array.isArray(ids)||!ids.length||ids.some(id=>typeof id!=='string'||!id))
    throw Error('请选择需要重试的私信')
   if(new Set(ids).size!==ids.length)throw Error('名单中有重复对象')
   const jobs=ids.map(id=>{
    if(this.isExcluded(id))throw Error('目标已被排除')
    const record=this.records[id]
    if(record?.status!=='retry_dm')throw Error('只有确认未提交的私信可在这里重试')
    return record
   })
   return this.begin('重试首条私信',null,task=>this.run(jobs,task,false,{skipFollow:true}),'delivery')
  }
  if(route==='return'){
   const jobs=this.waiting()
   if(!Array.isArray(body.ids)||body.ids.length!==jobs.length||jobs.some(job=>!body.ids.includes(job.person.uid)))
    throw Error('待回关名单已更新，请重新核对')
   if(!jobs.length)throw Error('当前没有等待回关的对象')
   const started=this.begin('检查回关',null,async task=>{
    try{await this.run(jobs,task,true)}
    catch(error){this.watch=null;throw error}
   },'delivery')
   if(body.watch===true)this.watch={ai:null,ids:new Set(body.ids)}
   return started
  }
  throw Error('未知操作')
 }
}
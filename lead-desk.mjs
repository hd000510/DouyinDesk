import {randomUUID} from 'node:crypto'
import {readFileSync,renameSync,writeFileSync} from 'node:fs'
import {pageNotice,rest} from './reading.mjs'
import {createAssist} from './ai.mjs'
import {videoInput,videoLinkQueue,keywordsFor,loadVideoEntries,readAccount,readVideo,readCurrentVideo,currentVideoId,openProfile,getRelation,waitForRelation,followLead,sendLead} from './lead-browser.mjs'

const home='https://www.douyin.com/'
const locked=new Set(['sent','review','retry_dm','unavailable','waiting_return','waiting_follow','follow_attempt','send_attempt'])
const pending=new Set(['waiting_return','waiting_follow'])
const gateTypes=new Set(['verification','login','restricted'])
const deliverySummary=[
 ['已发',['sent']],['等回关',['waiting_return','waiting_follow']],['未提交',['retry_dm','following']],
 ['待核对',['review','follow_attempt','send_attempt']],['不可触达',['unavailable']]
]
const readJson=file=>{
 try{return JSON.parse(readFileSync(file,'utf8'))}
 catch(error){if(error.code==='ENOENT')return {};throw error}
}
const saveJson=(file,value)=>{
 writeFileSync(file+'.tmp',JSON.stringify(value),'utf8')
 renameSync(file+'.tmp',file)
}

export function mergePeople(videos,self){
 const people=new Map()
 for(const video of videos)for(const row of video.output){
  if(row.uid===self||!row.name||(!row.text&&row.role!=='作者'))continue
  if(!people.has(row.uid))people.set(row.uid,{uid:row.uid,name:row.name,avatar:'',bio:'',sources:[]})
  const person=people.get(row.uid)
  person.avatar ||= row.avatar||''
  const {id,title,role,text,parentText}=row
  const previous=person.sources.find(item=>item.id===id&&item.role===role&&item.text===text&&item.parentText===parentText)
  if(!previous)person.sources.push({id,title,role,text,parentText,...(video.kind==='note'?{kind:'note'}:{})})
 }
 return [...people.values()]
}

export class LeadDesk{
 constructor({load,file,legacyFile,inspect=pageNotice,assistant=createAssist,browser={},watchInterval=15*60*1000}){
  Object.assign(this,{load,file,legacyFile,inspect,assistant,browser:
   {videoInput,videoLinkQueue,loadVideoEntries,readAccount,readVideo,readCurrentVideo,currentVideoId,openProfile,getRelation,waitForRelation,followLead,sendLead,...browser}})
  this.watchInterval=watchInterval
  this.saved=readJson(file)
  this.account=this.saved.account||null
  this.records=Object.assign(Object.create(null),this.saved.records)
  this.excluded=Object.assign(Object.create(null),this.saved.excluded)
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
  const preview=this.account&&this.saved.lastPreview
  this.candidates=Array.isArray(preview?.candidates)?preview.candidates:[]
  this.videos=Array.isArray(preview?.videos)?preview.videos:[]
  this.lastPreview=preview||null
  this.status=this.candidates.length?'已恢复上次筛选结果':'粘贴抖音视频链接，启动队列'
 }
 current(){
  const {account,videos,status,task,pause,records,browserPage}=this
  const candidates=this.candidates.filter(person=>!this.isExcluded(person.uid))
  const excluded=Object.values(this.excluded).sort((a,b)=>b.updated-a.updated)
  const legacy=readJson(this.legacyFile)
  const history=Object.fromEntries(candidates.filter(person=>legacy[account?.id+':dm:'+person.uid]).map(person=>[person.uid,'旧版有私信记录']))
  const queue=Object.values(records).map(({person,status,detail,updated})=>({person,status,detail,updated}))
  const linkQueue=this.linkBatch?.items||[]
  return {
   account,candidates,videos,status,task:task?.kind,pause:pause?.view||null,history,queue,linkQueue,excluded,
   canResumeLinks:!task&&linkQueue.some(item=>item.status==='queued'),
   watching:!!this.watch&&queue.some(item=>!this.isExcluded(item.person.uid)&&pending.has(item.status)),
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
  saveJson(this.file,{account:this.account,records:this.records,lastPreview:this.lastPreview,excluded:this.excluded})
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
 async getPage(){
  const modules=await this.load()
  if(!this.browserPage||this.browserPage.isClosed())this.browserPage=await modules.mcp.getPage()
  return {page:this.browserPage,modules}
 }
 begin(kind,config,work){
  if(this.task)throw Error('先完成、继续或停止当前任务')
  const task={kind,controller:new AbortController(),model:null,riskCache:new Map(),identityCheck:false}
  if(config)task.model=this.model(config,task)
  this.task=task
  this.modelProgress=null
  this.status='正在准备'+kind
  Promise.resolve().then(()=>work(task)).catch(error=>{
   this.status=task.controller.signal.aborted?'任务已停止，已提交项保留核对状态':String(error.message).slice(0,220)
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
  return {started:true}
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
    view:{id:randomUUID(),...risk},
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
  task.identityCheck=!!this.account
 }
 async resume(id){
  const pause=this.pause,task=this.task,page=this.browserPage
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
  if(this.task)this.task.controller.abort()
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
  const next=this.waiting()[0]
  if(!next){this.watch=null;return}
  this.watchTimer=setTimeout(()=>{
   if(this.task||!this.watch)return
   if(!this.browserPage||this.browserPage.isClosed()){
    this.watch=null
    this.status='专用浏览器已关闭，等待回关的记录已保留'
    return
   }
   const jobs=this.waiting(true).slice(0,10)
   if(!jobs.length){this.scheduleWatch();return}
   this.begin('后台检查回关',this.watch.ai,async task=>{
    try{await this.run(jobs,task,true)}
    catch(error){this.watch=null;throw error}
   })
  },Math.max(500,(next.nextCheck||Date.now())-Date.now()))
  this.watchTimer.unref()
 }
 async identity(page,task){
  const monitor=()=>this.monitor(page,task)
  let current=await this.browser.readAccount(page,monitor)
  if(task.identityCheck){
   task.identityCheck=false
   current=await this.browser.readAccount(page,monitor)
  }
  this.check(task)
  if(this.account&&current.id!==this.account.id)throw Error('独立浏览器登录的账号与本工作台绑定账号不同')
  this.account=current
  this.store()
  return current
 }
 async checkAfterPause(page,task){
  if(!task.identityCheck)return
  task.identityCheck=false
  const tab=await page.context().newPage()
  try{
   const current=await this.browser.readAccount(tab,async()=>{
    this.check(task)
    const issue=await this.classify(await this.inspect(tab),task)
    if(issue)throw Error('重新核验账号时仍有平台提示，请在专用浏览器核对后重新运行')
   })
   if(current.id!==this.account.id)throw Error('恢复后无法核实原登录账号')
  }finally{await tab.close().catch(()=>{});await page.bringToFront().catch(()=>{})}
 }
 async open(task){
  const {page}=await this.getPage()
  this.check(task)
  await page.goto(home,{waitUntil:'domcontentloaded',timeout:25000})
  await page.bringToFront()
  this.status='专用调试浏览器已打开，请在抖音页面登录'
 }
 async readSearchVideos(body,task,{firstOnly=false}={}){
  const requested=this.browser.videoInput(body.input)
  const limit=firstOnly?1:body.limit
  const {page,modules}=await this.getPage()
  const monitor=()=>this.monitor(page,task)
  if(!firstOnly)await this.identity(page,task)
  this.candidates=[]
  this.videos=[]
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
    if(firstOnly)this.preview={completed:[...completed],videos:videos.map(({id,title,read,readState,replyRead,missedReplies})=>({id,title,read,readState,replyRead,missedReplies})),people:mergePeople(videos,this.account?.id)}
   }
   completed.push({name,found:entries.length>0})
   if(firstOnly)this.preview={completed:[...completed],videos:[...this.videos],people:mergePeople(videos,this.account?.id)}
  }
  return {videos,completed}
 }
 async first(body,task){
  const {videos,completed}=await this.readSearchVideos(body,task,{firstOnly:true})
  if(body.commentScope==='all'&&videos.length===1){
   this.preparedComments={video:videos[0],created:Date.now()}
  }
  await this.browserPage.bringToFront().catch(()=>{})
  this.status='已逐词搜索 '+completed.length+' 次，读取 '+videos.length+' 条视频'
 }
 saveAnalysis(people){
  this.analysis=people.length?{people,videos:[...this.videos],accountId:this.account?.id??null}:null
 }

 async judge(people,examples,task,label){
  this.check(task)
  const eligible=people.filter(person=>!this.isExcluded(person.uid))
  this.status=label+' · '+eligible.length+' 位用户'
  this.modelProgress=null
  if(!eligible.length)return []
  try{
   return await task.model.operators(eligible,examples,24,{
    concurrency:2,
    onProgress:progress=>{
     if(task===this.task&&!task.controller.signal.aborted)this.modelProgress={...progress,label}
    }
   })
  }finally{
   if(task===this.task)this.modelProgress=null
  }
 }

 async retryAnalysis(body,task,snapshot){
  this.videos=snapshot.videos
  this.candidates=[]
  const result=await this.judge(snapshot.people,body.examples,task,'重新筛选已读评论')
  this.check(task)
  this.finishAnalysis(result,'已重新判断本次评论')
 }

 finishAnalysis(candidates,label){
  this.candidates=candidates
  this.lastPreview={candidates,videos:this.videos}
  this.store()
  const eligible=candidates.filter(person=>!this.isExcluded(person.uid))
  const confirmed=eligible.filter(person=>person.level==='confirmed').length
  const possible=eligible.length-confirmed
  this.status=label+' · 明确 '+confirmed+' 人，疑似 '+possible+' 人'
 }

 async runLinkQueue(batch,examples,task){
  this.linkBatch=batch
  this.candidates=[]
  this.videos=batch.videos.map(({id,title,read,readState,replyRead,missedReplies})=>({id,title,read,readState,replyRead,missedReplies}))
  this.analysis=null
  const seen=new Set(batch.videos.map(video=>video.id))
  try{
   const {page,modules}=await this.getPage()
   const monitor=()=>this.monitor(page,task)
   await this.identity(page,task)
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
      scroll:false,fullComments:batch.fullComments,includeReplies:batch.fullComments,
      skipVideo:id=>seen.has(id),
      onCount:read=>{item.read=read;progress()},
      onReplies:read=>{item.replyRead=read;progress()}
     })
     this.check(task)
     if(video.duplicate||seen.has(video.id)){
      item.status='duplicate'
      item.detail='跳转后发现这条视频已经读过'
      continue
     }
     const {id,title,read,readState,replyRead,missedReplies}=video
     item.title=title
     item.read=read
     item.replyRead=replyRead||0
     item.status=read||replyRead?'done':'empty'
     item.detail=missedReplies?'有 '+missedReplies+' 处回复未确认加载':item.status==='empty'?'页面未提供可读取的评论':''
     batch.videos.push(video)
     this.videos.push({id,title,read,readState,replyRead,missedReplies})
     seen.add(id)
    }catch(error){
     this.check(task)
     await monitor()
     item.status='failed'
     item.detail=String(error.message||'视频读取失败').slice(0,170)
    }finally{
     if(item.status==='reading'){
      item.status='queued'
      item.detail='上次未读完，续跑时从这条重新打开'
     }
    }
   }
  }finally{
   this.saveAnalysis(mergePeople(batch.videos,this.account?.id))
  }
  this.check(task)
  const people=this.analysis?.people||[]
  const counts=[
   [batch.videos.length,'条作品已读取'],
   [batch.items.filter(item=>item.status==='duplicate').length,'条重复'],
   [batch.items.filter(item=>item.status==='failed').length,'条打不开']
  ].filter(([count])=>count).map(([count,label])=>count+' '+label)
  const label='链接队列完成'+(counts.length?' · '+counts.join('，'):'')
  if(!people.length){
   this.finishAnalysis([],label+'，没有可筛选的内容')
   return
  }
  const candidates=await this.judge(people,examples,task,'智能体正在筛选队列评论')
  this.check(task)
  this.finishAnalysis(candidates,label)
 }

 async scan(body,task){
  const {videos,completed}=await this.readSearchVideos(body,task)
  const page=this.browserPage
  const monitor=()=>this.monitor(page,task)
  const people=mergePeople(videos,this.account.id)
  this.saveAnalysis(people)
  const first=await this.judge(people,body.examples,task,'智能体正在筛选站长')
  this.check(task)
  const matched=new Set(first.map(person=>person.uid))
  const unreviewed=people.filter(person=>!matched.has(person.uid)&&!this.isExcluded(person.uid))
  const authors=unreviewed.filter(person=>person.sources.some(source=>source.role==='作者'))
  const other=unreviewed.filter(person=>!authors.includes(person)).sort((a,b)=>b.sources.length-a.sources.length)
  const profiles=[...first,...authors,...other.slice(0,6)].slice(0,24)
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
  this.analysis=null
  this.videos=[]
  this.candidates=[]
  if(!this.browserPage||this.browserPage.isClosed())throw Error('请先打开专用浏览器，在里面打开一个视频和评论区')
  const {page:anchor,modules}=await this.getPage()
  const tabs=anchor.context().pages().filter(tab=>currentVideoId(tab.url()))
  const visible=[]
  for(const tab of tabs)if(await tab.evaluate(()=>!document.hidden).catch(()=>false))visible.push(tab)
  const page=visible.length===1?visible[0]:tabs.length===1?tabs[0]:anchor
  this.browserPage=page
  const fullComments=body.commentScope!=='loaded'
  let top=0,replies=0
  const progress=()=>{this.status='正在读取当前视频 · 一级评论 '+top+' 条，楼中楼 '+replies+' 条'}
  progress()
  const prepared=this.preparedComments
  const reusable=fullComments&&prepared?.video.id===currentVideoId(page.url())&&Date.now()-prepared.created<10*60*1000
  const video=reusable?prepared.video:await this.browser.readCurrentVideo(page,modules.dm,()=>this.monitor(page,task),{
   openComments:true,fullComments,includeReplies:fullComments,
   onCount:count=>{top=count;progress()},
   onReplies:count=>{replies=count;progress()}
  })
  this.check(task)
  const {id,title,read,readState,replyRead,missedReplies}=video
  this.videos=[{id,title,read,readState,replyRead,missedReplies}]
  const people=mergePeople([video],this.account?.id)
  if(!video.read&&!video.replyRead&&!people.length){
   this.status='没有读到已加载的评论，请先在视频页打开评论区'
   return
  }
  this.saveAnalysis(people)
  const candidates=await this.judge(people,body.examples,task,'智能体正在筛选当前视频')
  this.check(task)
  this.finishAnalysis(candidates,'当前视频筛选完成')
 }
 selected(body){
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
   if(!person||locked.has(this.records[id]?.status)||legacy[this.account?.id+':dm:'+id])throw Error('名单已变化，或所选对象已有联系记录')
   return {person,message:text}
  })
 }
 async run(jobs,task,isPending,{skipFollow=false}={}){
  const {page}=await this.getPage()
  const monitor=()=>this.monitor(page,task)
  await this.identity(page,task)
  for(const [index,job] of jobs.entries()){
   const {person,message}=job
   if(this.isExcluded(person.uid))continue
   if(index)await rest(10000,()=>this.check(task),monitor)
   if(this.isExcluded(person.uid))continue
   const label=person.name+' · '+(index+1)+' / '+jobs.length
   this.status=(isPending?'正在检查回关 ':'正在核对 ')+label
   let committed=false
   const beforeAction=kind=>{
    this.check(task)
    if(task.identityCheck)throw Error('暂停恢复后，当前操作需重新核验')
    if(this.isExcluded(person.uid))throw Error('目标已被排除')
    this.update(person,message,kind==='关注'?'follow_attempt':'send_attempt','已进入'+kind+'提交阶段')
    committed=true
   }
   const safeMonitor=async()=>{
    await monitor()
    await this.checkAfterPause(page,task)
   }
   try{
    const profile=await this.browser.openProfile(page,person,safeMonitor)
    let target={...person,name:profile.name}
    let relation=(await this.browser.getRelation(page)).state
    if(skipFollow&&relation==='unknown')relation=(await this.browser.waitForRelation(page,safeMonitor)).state
    if(this.isExcluded(person.uid))continue
    if(isPending&&relation!=='mutual'){
     const record=this.records[person.uid]
     this.update(person,message,record.status,'已检查，尚未看到回关')
     continue
    }
    if(!isPending&&!skipFollow)relation=await this.browser.followLead(page,target,safeMonitor,()=>beforeAction('关注'))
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
    const submit=()=>this.browser.sendLead(page,target,message,safeMonitor,()=>beforeAction('私信'))
    let attempt=1
    let result=await submit()
    while(result.status==='retry_dm'&&!committed&&attempt<3&&!this.isExcluded(person.uid)){
     this.status='准备第 '+(attempt+1)+' / 3 次私信尝试 · '+label
     await rest(2500,()=>this.check(task),safeMonitor)
     if(this.isExcluded(person.uid))break
     const profile=await this.browser.openProfile(page,target,safeMonitor)
     target={...target,name:profile.name}
     relation=(await this.browser.waitForRelation(page,safeMonitor)).state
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
    const status=committed&&result.status==='retry_dm'?'review':result.status
    const attempts=attempt>1?'（本次尝试 '+attempt+' 次）':''
    this.update(target,message,status,result.detail+attempts)
   }catch(error){
    this.check(task)
    await safeMonitor()
    if(!committed&&this.isExcluded(person.uid)){
     if(this.records[person.uid]?.status==='following')this.update(person,message,'retry_dm','已确认关注，排除后未提交私信')
     continue
    }
    this.update(person,message,'review',(committed?'已进入提交步骤。':'')+String(error.message).slice(0,160))
   }
  }
  const outcomes=jobs.map(job=>this.records[job.person.uid]?.status)
  const totals=deliverySummary.flatMap(([label,states])=>{
   const count=outcomes.filter(status=>states.includes(status)).length
   return count?[label+' '+count+' 人']:[]
  })
  const done=isPending?'回关检查结束':skipFollow?'首条私信重试结束':'本次触达结束'
  this.status=done+(totals.length?' · '+totals.join('，'):'')
 }
 async route(route,body){
  if(route==='state')return this.current()
  if(route==='resume'){await this.resume(body.id);return {}}
  if(route==='stop')return this.stop()
  if(route==='exclude'||route==='restore-target')return this.setExcluded(body.id,route==='exclude')
  if(route==='open')return this.begin('打开浏览器',null,task=>this.open(task))
  if(route==='current'){
   if(!body.ai)throw Error('先配置智能体使用的模型')
   return this.begin('筛选当前视频',body.ai,task=>this.scanCurrent(body,task))
  }
  if(route==='retry-analysis'){
   if(!body.ai)throw Error('先配置智能体使用的模型')
   const snapshot=this.analysis
   if(!snapshot?.people.length||snapshot.accountId!==(this.account?.id??null))
    throw Error('当前没有可复用的已读评论')
   return this.begin('重新筛选已读评论',body.ai,task=>this.retryAnalysis(body,task,snapshot))
  }
  if(route==='link-queue'){
   if(!body.ai)throw Error('先配置智能体使用的模型')
   const items=this.browser.videoLinkQueue(body.links)
   if(!items.some(item=>item.status==='queued'))throw Error('没有能加入队列的抖音视频链接')
   const batch={items,videos:[],fullComments:body.commentScope!=='loaded'}
   return this.begin('读取视频链接队列',body.ai,task=>this.runLinkQueue(batch,body.examples,task))
  }
  if(route==='resume-links'){
   if(!body.ai)throw Error('先配置智能体使用的模型')
   const batch=this.linkBatch
   if(!batch?.items.some(item=>item.status==='queued'))throw Error('队列没有待处理的视频')
   return this.begin('继续视频链接队列',body.ai,task=>this.runLinkQueue(batch,body.examples,task))
  }
  if(route==='first-preview')return this.preview||{completed:[],videos:[],people:[]}
  if(route==='first'){
   this.browser.videoInput(body.input)
   return this.begin('读取每个关键词的第一条视频',null,task=>this.first(body,task))
  }
  if(route==='scan'){
   this.browser.videoInput(body.input)
   if(!Number.isInteger(body.limit)||body.limit<1||body.limit>5)throw Error('视频数量应在 1 到 5 之间')
   if(!body.ai)throw Error('先配置智能体使用的模型')
   return this.begin('筛选站长',body.ai,task=>this.scan(body,task))
  }
  if(route==='resolve'){
   if(this.task)throw Error('请先等待当前任务完成')
   const record=this.records[body.id]
   if(record?.status!=='review')throw Error('该记录无需人工核对')
   if(body.result==='sent')this.update(record.person,record.message,'sent','你已在抖音会话中确认私信发出')
   else if(body.result==='waiting_return'){
    if(this.isExcluded(body.id))throw Error('目标已被排除')
    this.update(record.person,record.message,'waiting_return','你已确认关注成功、私信未发出，等待对方回关')
    this.watch??={ai:body.ai}
    this.scheduleWatch()
   }
   else throw Error('请选择已核对的结果')
   return {}
  }
  if(route==='send'){
   if(!body.ai)throw Error('请为本次触达配置智能体')
   const jobs=this.selected(body)
   const started=this.begin('关注和私信',body.ai,task=>this.run(jobs,task,false))
   this.watch={ai:body.ai}
   return started
  }
  if(route==='retry-dm'||route==='retry-dm-batch'){
   const ids=route==='retry-dm'?[body.id]:body.ids
   if(!Array.isArray(ids)||!ids.length||ids.some(id=>typeof id!=='string'||!id))
    throw Error('请选择需要重试的私信')
   if(new Set(ids).size!==ids.length)throw Error('名单中有重复对象')
   if(!body.ai)throw Error('请为本次重试配置智能体')
   const jobs=ids.map(id=>{
    if(this.isExcluded(id))throw Error('目标已被排除')
    const record=this.records[id]
    if(record?.status!=='retry_dm')throw Error('只有确认未提交的私信可在这里重试')
    return record
   })
   return this.begin('重试首条私信',body.ai,task=>this.run(jobs,task,false,{skipFollow:true}))
  }
  if(route==='return'){
   if(!body.ai)throw Error('请为回关检查配置智能体')
   const jobs=this.waiting()
   if(!jobs.length)throw Error('当前没有等待回关的对象')
   const started=this.begin('检查回关',body.ai,task=>this.run(jobs,task,true))
   this.watch={ai:body.ai}
   return started
  }
  throw Error('未知操作')
 }
}
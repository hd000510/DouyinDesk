const $=id=>document.getElementById(id)
const selected=new Set()
const retrySelected=new Set()
const labels={sent:'已发',following:'已关注',review:'待人工核对',retry_dm:'未提交私信',unavailable:'不可触达',waiting_return:'等待回关',waiting_follow:'等待关注确认和回关',follow_attempt:'正在核对关注',send_attempt:'正在核对发送'}
let view={candidates:[],queue:[],history:{},linkQueue:[],excluded:[]},loading=false,lastSignature='',linkSignature='',pauseId='',requestId=0

let activeView='',levelFilter='all',detailId='',detailSignature=''
const navButtons=[...document.querySelectorAll('[data-view]')]
const levelButtons=[...document.querySelectorAll('[data-level]')]
const followupStates={
 unsent:['retry_dm','following'],waiting:['waiting_return','waiting_follow'],review:['review'],sent:['sent']
}
function showView(name){
 activeView=name
 for(const button of navButtons){
  const active=button.dataset.view===name
  $(button.getAttribute('aria-controls')).hidden=!active
  if(active)button.setAttribute('aria-current','page')
  else button.removeAttribute('aria-current')
 }
}
for(const button of navButtons)button.onclick=()=>showView(button.dataset.view)
for(const button of levelButtons)button.onclick=()=>{
 levelFilter=button.dataset.level
 for(const choice of levelButtons)choice.setAttribute('aria-pressed',String(choice===button))
 $('candidate-scroll').scrollTop=0
 renderCandidates()
 controls()
}
$('back-to-candidates').onclick=()=>{
 document.querySelector('.candidate-grid').classList.remove('show-detail')
 $('results').querySelector('button[aria-current=true]')?.focus()
}
$('followup-status').onchange=()=>{
 $('followup-scroll').scrollTop=0
 renderFollowup()
 controls()
}
function openSettings(){
 if(!$('settings').open)$('settings').showModal()
}

function add(parent,tag,value,style){
 const element=document.createElement(tag)
 if(value!==undefined)element.textContent=value
 if(style)element.className=style
 parent.append(element)
 return element
}
function link(parent,type,id,text){
 const anchor=add(parent,'a',text)
 anchor.href='https://www.douyin.com/'+type+'/'+encodeURIComponent(id)
 anchor.target='_blank'
 anchor.rel='noopener noreferrer'
 return anchor
}
async function call(action,data={}){
 const reply=await fetch('/leads/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-Desk':'1'},body:JSON.stringify(data)})
 const result=await reply.json()
 if(!reply.ok)throw Error(result.error||'请求失败')
 return result
}
function config(required=false){
 const ai=Object.fromEntries(['model','endpoint','key'].map(id=>[id,$(id).value.trim()]))
 if(ai.key&&ai.endpoint&&ai.model)return ai
 if(required){openSettings();$('key').focus();throw Error('请填写智能体模型的接口地址、模型名和 API Key')}
}
const preferences=['endpoint','model','examples','message','commentScope']
try{
 const saved=JSON.parse(localStorage.getItem('single-leads.settings')||'{}')
 for(const id of preferences)if(typeof saved[id]==='string')$(id).value=saved[id]
}catch{}
for(const id of preferences)$(id).addEventListener('input',()=>{
 try{localStorage.setItem('single-leads.settings',JSON.stringify(Object.fromEntries(preferences.map(name=>[name,$(name).value]))))}catch{}
 controls()
})

function isExcluded(id){
 return (view.excluded||[]).some(person=>person.uid===id)
}
function exclusionButton(parent,person,restore=false){
 const action=restore?'恢复':'排除'
 const button=add(parent,'button',action,'small-button')
 button.setAttribute('aria-label',action+' '+person.name)
 button.dataset.exclusion='true'
 button.onclick=()=>request(restore?'restore-target':'exclude',{id:person.uid})
}
function retryableIds(){
 return view.queue.filter(item=>item.status==='retry_dm'&&!isExcluded(item.person.uid)).map(item=>item.person.uid)
}
function controls(){
 const active=!!view.task||loading
 $('search').querySelectorAll('button,input,select,textarea').forEach(el=>{el.disabled=active})
 $('open').disabled=active
 $('retry-analysis').hidden=!view.analysisReady
 $('retry-analysis').disabled=active||!view.analysisReady
 $('resume-links').hidden=!view.canResumeLinks
 $('resume-links').disabled=active||!view.canResumeLinks
 $('stop').hidden=!view.task&&!view.watching
 $('stop').disabled=!view.task&&!view.watching
 $('stop').textContent=view.task?'停止任务':'停止后台检查'
 $('send').disabled=active||!selected.size||!$('message').value.trim()
 $('return').disabled=active||!view.queue.some(job=>!isExcluded(job.person.uid)&&['waiting_return','waiting_follow'].includes(job.status))
 $('resume').disabled=loading||!view.pause
 for(const button of document.querySelectorAll('[data-review]'))button.disabled=active
 for(const button of document.querySelectorAll('[data-exclusion]'))button.disabled=loading
 const retryIds=retryableIds()
 const selectAll=$('retry-select-all')
 $('retry-controls').hidden=!retryIds.length
 selectAll.disabled=active
 selectAll.checked=retryIds.length>0&&retrySelected.size===retryIds.length
 selectAll.indeterminate=retrySelected.size>0&&!selectAll.checked
 $('retry-batch').disabled=active||!retrySelected.size
 $('retry-batch').textContent='批量重发首条私信'+(retrySelected.size?'（'+retrySelected.size+' 人）':'')
 for(const input of $('queue').querySelectorAll('[data-retry-id]'))input.disabled=active
 $('count').textContent='已选 '+selected.size+' 人'
 for(const input of $('results').querySelectorAll('input[type=checkbox]'))input.disabled=active||input.dataset.lock==='true'
}
function renderLinks(items){
 const list=$('link-queue')
 $('link-empty').hidden=!!items.length
 const labels={queued:'排队中',reading:'读取中',done:'已读取',empty:'未读到评论',duplicate:'已去重',failed:'打不开'}
 $('nav-reading').textContent=items.length
 $('link-queue-summary').textContent=items.length?'已处理 '+items.filter(item=>!['queued','reading'].includes(item.status)).length+' / '+items.length:''
 list.replaceChildren()
 for(const item of items){
  const row=add(list,'li',undefined,'link-queue-item')
  const title=item.title||item.url||item.label||'抖音作品'
  if(item.url){
   const target=add(row,'a',title)
   target.href=item.url
   target.target='_blank'
   target.rel='noopener noreferrer'
  }else add(row,'strong',title)
  add(row,'span',labels[item.status]||item.status,'link-status')
  let detail=item.detail||''
  if(typeof item.read==='number'){
   detail='一级 '+item.read+' 条，楼中楼 '+(item.replyRead||0)+' 条'+(detail?' · '+detail:'')
  }
  if(detail)add(row,'small',detail,'link-detail')
 }
}
function avatar(parent,person,large=false){
 const style=large?'avatar large':'avatar'
 const initial=Array.from(person.name||'？')[0]
 if(!person.avatar){add(parent,'span',initial,style).setAttribute('aria-hidden','true');return}
 const image=add(parent,'img',undefined,style)
 image.alt=''
 image.width=large?48:34
 image.height=image.width
 image.referrerPolicy='no-referrer'
 image.onerror=()=>{
  const fallback=document.createElement('span')
  fallback.textContent=initial
  fallback.className=style
  fallback.setAttribute('aria-hidden','true')
  image.replaceWith(fallback)
 }
 image.src=person.avatar
}
function renderDetail(person,previous){
 const signature=JSON.stringify([person,previous])
 if(signature===detailSignature)return
 detailSignature=signature
 $('detail-scroll').scrollTop=0
 const detail=$('candidate-detail')
 detail.replaceChildren()
 if(!person){
  add(detail,'p','暂无可查看的候选','empty')
  return
 }
 const head=add(detail,'div',undefined,'profile')
 avatar(head,person,true)
 const identity=add(head,'div')
 add(identity,'strong',person.name)
 link(identity,'user',person.uid,'打开抖音主页')
 if(previous)add(identity,'small',previous)
 exclusionButton(head,person)
 for(const [label,text] of [
  ['主页简介',person.bio||'主页未读到公开简介'],
  ['识别依据',person.reason+' · 「'+person.evidence+'」']
 ]){
  const section=add(detail,'div',undefined,'detail-copy')
  add(section,'h3',label)
  add(section,'p',text)
 }
 const sources=add(detail,'section',undefined,'detail-copy')
 add(sources,'h3','关联评论和作品 · '+person.sources.length)
 const list=add(sources,'div',undefined,'source-list')
 for(const source of person.sources){
  const quote=add(list,'blockquote')
  link(quote,source.kind==='note'?'note':'video',source.id,source.title||'查看作品')
  add(quote,'small',source.role)
  add(quote,'p',source.text)
 }
}
function renderCandidates(){
 const results=$('results')
 const records=new Map(view.queue.map(item=>[item.person.uid,item]))
 const people=new Map(view.candidates.map(person=>[person.uid,person]))
 const locked=id=>!!view.history[id]||records.has(id)&&records.get(id).status!=='following'
 const prior=id=>view.history[id]||labels[records.get(id)?.status]||records.get(id)?.status
 for(const id of selected)if(!people.has(id)||locked(id))selected.delete(id)
 const matching=view.candidates.filter(person=>levelFilter==='all'||person.level===levelFilter||levelFilter==='selected'&&selected.has(person.uid))
 const current=matching.find(person=>person.uid===detailId)||matching[0]
 detailId=current?.uid||''
 if(!current)document.querySelector('.candidate-grid').classList.remove('show-detail')
 $('nav-candidates').textContent=people.size
 results.replaceChildren()
 for(const level of ['confirmed','possible']){
  if(levelFilter!=='all'&&levelFilter!=='selected'&&level!==levelFilter)continue
  const group=add(results,'section',undefined,'group')
  const entries=matching.filter(person=>person.level===level)
  add(group,'h2',(level==='confirmed'?'明确':'疑似')+' · '+entries.length)
  for(const person of entries){
   const row=add(group,'article',undefined,'person')
   row.classList.toggle('current',person.uid===detailId)
   const checkbox=add(row,'input')
   checkbox.type='checkbox'
   checkbox.setAttribute('aria-label','勾选 '+person.name)
   checkbox.dataset.lock=String(locked(person.uid))
   checkbox.checked=selected.has(person.uid)
   checkbox.onchange=()=>{
    if(checkbox.checked)selected.add(person.uid)
    else selected.delete(person.uid)
    if(levelFilter==='selected')renderCandidates()
    controls()
   }
   const inspect=add(row,'button',undefined,'inspect-button')
   inspect.setAttribute('aria-current',String(person.uid===detailId))
   inspect.setAttribute('aria-label','查看 '+person.name)
   avatar(inspect,person)
   const copy=add(inspect,'span',undefined,'person-copy')
   add(copy,'span',person.name,'person-name')
   add(copy,'span',prior(person.uid)||person.evidence||person.bio,'muted')
   inspect.onclick=()=>{
    const previous=results.querySelector('button[aria-current=true]')
    previous?.setAttribute('aria-current','false')
    previous?.closest('.person').classList.remove('current')
    detailId=person.uid
    inspect.setAttribute('aria-current','true')
    row.classList.add('current')
    document.querySelector('.candidate-grid').classList.add('show-detail')
    renderDetail(person,prior(person.uid))
    controls()
    if($('back-to-candidates').getClientRects().length)$('back-to-candidates').focus()
   }
  }
 }
 if(!matching.length)add(results,'p',levelFilter==='selected'?'暂无勾选的候选':'暂无符合条件的候选','empty')
 renderDetail(current,current&&prior(current.uid))
}
function renderExcluded(){
 const excluded=view.excluded||[]
 $('nav-excluded').textContent=excluded.length
 $('excluded-summary').textContent='已排除 · '+excluded.length
 $('excluded-empty').hidden=!!excluded.length
 const excludedList=$('excluded-list')
 excludedList.replaceChildren()
 for(const person of excluded){
  const row=add(excludedList,'li',undefined,'qrow tools between')
  link(row,'user',person.uid,person.name)
  exclusionButton(row,person,true)
 }
}
function renderFollowup(){
 const queue=$('queue')
 const available=new Set(retryableIds())
 for(const id of retrySelected)if(!available.has(id))retrySelected.delete(id)
 queue.replaceChildren()
 const summary=[
  ['已发',['sent']],['等回关',['waiting_return','waiting_follow']],['未提交',['retry_dm','following']],
  ['待核对',['review']],['不可触达',['unavailable']]
 ].flatMap(([label,states])=>{
  const count=view.queue.filter(item=>states.includes(item.status)&&(label!=='等回关'||!isExcluded(item.person.uid))).length
  return count?[label+' '+count+' 人']:[]
 })
 $('queue-summary').hidden=!summary.length
 $('queue-summary').textContent=summary.join('　·　')
 $('nav-followup').textContent=view.queue.length
 const states=followupStates[$('followup-status').value]
 const items=view.queue.filter(item=>!states||states.includes(item.status)).sort((a,b)=>b.updated-a.updated)
 if(!items.length)add(queue,'p','暂无符合条件的跟进记录','empty')
 for(const item of items){
  const row=add(queue,'div',undefined,'qrow')
  const head=add(row,'div',undefined,'tools')
  const excluded=isExcluded(item.person.uid)
  if(available.has(item.person.uid)){
   const checkbox=add(head,'input')
   checkbox.type='checkbox'
   checkbox.dataset.retryId=item.person.uid
   checkbox.checked=retrySelected.has(item.person.uid)
   checkbox.setAttribute('aria-label','勾选重发 '+item.person.name)
   checkbox.onchange=()=>{
    if(checkbox.checked)retrySelected.add(item.person.uid)
    else retrySelected.delete(item.person.uid)
    controls()
   }
  }
  link(head,'user',item.person.uid,item.person.name)
  add(head,'strong',labels[item.status]||item.status)
  if(excluded)add(head,'small','已排除')
  else exclusionButton(head,item.person)
  add(row,'p',item.detail)
  if(item.status==='retry_dm'&&!excluded){
   const button=add(row,'button','重试首条私信')
   button.dataset.review='true'
   button.onclick=()=>{
    try{
     const ai=config(true)
     if(confirm('确认向 '+item.person.name+' 重试原来配置的首条私信？'))request('retry-dm',{id:item.person.uid,ai})
    }catch(error){alert(error.message)}
   }
  }
  if(item.status==='review'){
   const actions=add(row,'div',undefined,'tools')
   for(const [result,label] of [['sent','核对为已发'],['waiting_return','已关注但未发，等回关']]){
    if(excluded&&result==='waiting_return')continue
    const button=add(actions,'button',label)
    button.dataset.review='true'
    button.onclick=()=>{
     try{
      const ai=result==='waiting_return'?config(true):undefined
      if(confirm('请先在抖音会话核对，确认标记为「'+label+'」？'))request('resolve',{id:item.person.uid,result,ai})
     }catch(error){alert(error.message)}
    }
   }
  }
 }
}
function render(){
 renderCandidates()
 renderFollowup()
 renderExcluded()
}
function displayPause(pause){
 $('pause').hidden=!pause
 document.title=pause?'等待处理 · 拾言':'拾言 · 抖音站长工作台'
 if(!pause){pauseId='';return}
 $('signal').textContent=pause.source+' · '+pause.text
 $('opinion').textContent=pause.opinion?'智能体判断 · '+pause.opinion.reason:'页面检测已暂停任务，等待人工核对。'
 if(pauseId!==pause.id){
  pauseId=pause.id
  if('Notification' in window&&Notification.permission==='granted')new Notification('拾言任务已暂停',{body:pause.text,tag:'douyin-desk-pause'})
 }
}
async function refresh(){
 const id=++requestId
 try{
  const state=await call('state')
  if(id!==requestId)return
  view=state
  if(!activeView)showView(state.candidates.length?'candidates':'reading')
  $('status').textContent=state.status
  $('account').textContent=state.account?.name||'账号未核验'
  const stops={end:'页面显示没有更多评论','no-growth':'连续检查无新增','no-scroll':'未找到可继续翻页的评论列表'}
  const reasons=[...new Set(state.videos.map(video=>stops[video.readState]).filter(Boolean))]
  $('source').textContent=[
   state.videos.length?state.videos.length+' 条作品 · 读取 '+state.videos.reduce((sum,video)=>sum+video.read,0)+' 条已加载的一级评论':'',
   state.videos.some(video=>video.replyRead!==undefined)?'楼中楼 '+state.videos.reduce((sum,video)=>sum+(video.replyRead||0),0)+' 条':'',
   state.videos.some(video=>video.missedReplies)?'部分展开操作没有确认加载结果':'',
   reasons.join('、'),state.watching?'后台每 15 分钟检查待回关线索':''
  ].filter(Boolean).join('　·　')
  displayPause(state.pause)
  const progress=state.modelProgress
  $('model-progress').hidden=!progress
  if(progress){
   $('model-batches').max=progress.total
   $('model-batches').value=progress.done
   $('model-progress-label').textContent=progress.done+' / '+progress.total+' 批'
  }
  const signature=JSON.stringify([state.candidates,state.queue,state.history,state.excluded])
  if(signature!==lastSignature){lastSignature=signature;render()}
  const links=JSON.stringify(state.linkQueue||[])
  if(links!==linkSignature){linkSignature=links;renderLinks(state.linkQueue||[])}
 }catch(error){if(id===requestId)$('status').textContent=error.message}
 finally{if(id===requestId)controls()}
}
function showError(error){
 const outlet=$('request-error')
 outlet.textContent=error?.message||''
 outlet.hidden=!error
}
async function request(action,data){
 if(loading)return
 loading=true
 showError()
 controls()
 try{return await call(action,data)}
 catch(error){showError(error)}
 finally{loading=false;await refresh()}
}
$('model-settings').onclick=()=>openSettings()
$('open').onclick=()=>request('open')
$('stop').onclick=()=>request('stop')
$('resume').onclick=()=>request('resume',{id:view.pause?.id})
$('retry-analysis').onclick=()=>{
 try{request('retry-analysis',{examples:$('examples').value,ai:config(true)})}
 catch(error){showError(error)}
}
$('current').onclick=()=>{
 try{
  const ai=config(true)
  selected.clear()
  request('current',{examples:$('examples').value,commentScope:$('commentScope').value,ai})
 }catch(error){alert(error.message)}
}
$('search').onsubmit=event=>{
 event.preventDefault()
 try{
  const ai=config(true)
  selected.clear()
  request('link-queue',{links:$('input').value,examples:$('examples').value,commentScope:$('commentScope').value,ai})
 }catch(error){showError(error)}
}
$('resume-links').onclick=()=>{
 try{request('resume-links',{examples:$('examples').value,ai:config(true)})}
 catch(error){showError(error)}
}
$('send').onclick=async()=>{
 const message=$('message').value.trim()
 if(!selected.size||!message)return
 let ai
 try{ai=config(true)}catch(error){return alert(error.message)}
 if(!confirm('确认使用当前抖音账号，给所选 '+selected.size+' 位候选人关注并尝试发送以下首条私信？\n\n'+message))return
 if(await request('send',{ids:[...selected],message,ai})){selected.clear();render();controls()}
}
$('retry-select-all').onchange=event=>{
 retrySelected.clear()
 if(event.target.checked)for(const id of retryableIds())retrySelected.add(id)
 for(const input of $('queue').querySelectorAll('[data-retry-id]'))input.checked=retrySelected.has(input.dataset.retryId)
 controls()
}
$('retry-batch').onclick=async()=>{
 if(!retrySelected.size)return
 try{
  const ai=config(true)
  const ids=[...retrySelected]
  if(!confirm('确认给所选 '+ids.length+' 人重发各自原来的首条私信？'))return
  if(await request('retry-dm-batch',{ids,ai})){
   retrySelected.clear()
   render()
   controls()
  }
 }catch(error){showError(error)}
}
$('return').onclick=()=>{
 try{request('return',{ai:config(true)})}catch(error){alert(error.message)}
}
if('Notification' in window&&Notification.permission==='default'){
 $('notify').hidden=false
 $('notify').onclick=async()=>{await Notification.requestPermission();$('notify').hidden=true}
}
refresh()
setInterval(refresh,1250)

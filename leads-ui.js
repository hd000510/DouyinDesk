import {videoLinkQueue} from './video-links.mjs'
import {$,all,el,button,icon,drawIcon,toast,external} from './desk-ui.js'
import {createRecords} from './records-ui.js'
import {createCandidates} from './candidates-ui.js'

const blank=()=>({candidates:[],videos:[],resultVideos:[],queue:[],history:{},linkQueue:[],excluded:[]})
let view=blank(),mode='links',demoId='',requestId=0,pending=false,connected=false,poll
let lastList='',lastQueue='',pauseId='',dismissed='',tabId='',settings={},realDraft,screenId=''
const records=createRecords({request,exclude})
const candidates=createCandidates({exclude,onSelection:compose})
const busy=()=>pending||!!view.task||!connected
const activeScreen=()=>view.phase==='screen'
const isDemo=()=>!!demoId
const preferences=['endpoint','model','examples','message','commentScope','method']
try{
 const saved=JSON.parse(localStorage.getItem('single-leads.settings')||'{}')
 for(const key of preferences)if(typeof saved[key]==='string')$(key).value=saved[key]
 $('input').value=sessionStorage.getItem('leads.input')||''
}catch{}
if(!$('commentScope').value)$('commentScope').value='all'
if(!$('method').value)$('method').value='local'
function readSettings(){
 return Object.fromEntries(['endpoint','model','key','examples'].map(k=>[k,$(k).value.trim()]))
}
settings=readSettings()
function save(){
 if(demoId)return
 try{
  const data=Object.fromEntries(preferences.map(k=>[k,settings[k]??$(k).value]))
  localStorage.setItem('single-leads.settings',JSON.stringify(data))
  sessionStorage.setItem('leads.input',$('input').value)
 }catch{}
}
function changeView(name){
 for(const btn of all('[data-view]')){
  const active=btn.dataset.view===name
  if(active)btn.setAttribute('aria-current','page')
  else btn.removeAttribute('aria-current')
  $(btn.dataset.view).hidden=!active
 }
 $('view-records').hidden=name!=='desk'||view.outcome?.phase!=='delivery'
 $('account-menu').hidden=true
}
for(const button of all('[data-view]'))button.onclick=()=>changeView(button.dataset.view)
$('view-records').onclick=()=>changeView('history')

function error(message=''){
 $('error-copy').textContent=message
 $('request-error').hidden=!message
}
$('clear-error').onclick=()=>error()
$('dismiss').onclick=()=>{dismissed=view.outcome?.id;renderActivity()}

async function api(action,data={},session=demoId){
 const path='/leads/'+(session?'demo/':'')+action
 let response
 try{
  response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-Desk':'1'},
   body:JSON.stringify(session?{...data,demoId:session}:data),signal:AbortSignal.timeout(12000)})
 }catch{throw Error('工作台连接中断，请检查本地服务。已提交的操作请先核对记录。')}
 const result=await response.json()
 if(!response.ok)throw Error(result.error||'操作未完成')
 return result
}
async function refresh(){
 const id=++requestId
 clearTimeout(poll)
 try{
  const next=await api('state')
  if(id!==requestId)return
  if(!connected)error()
  connected=true
  const screen=next.phase==='screen'?next.taskId:next.outcome?.phase==='screen'?next.outcome.id:null
  if(screen&&screen!==screenId){
   screenId=screen
   candidates.reset()
   lastList=''
  }
  if($('link-preview').open&&next.task)$('link-preview').close()
  if($('comments').open&&(next.revision!==view.revision||next.task))$('comments').close()
  if($('details').open&&(next.analysisId!==view.analysisId||next.revision!==view.revision||next.task))$('details').close()
  view=next
 }catch(e){
  if(id!==requestId)return
  connected=false
  error(e.message)
 }finally{
  if(id===requestId){
   render()
   poll=setTimeout(refresh,view.task?650:2400)
  }
 }
}
async function request(action,data){
 if(pending)return
 const session=demoId
 pending=true
 ++requestId
 clearTimeout(poll)
 error()
 render()
 try{return await api(action,data,session)}
 catch(e){error(e.message)}
 finally{
  pending=false
  if(session===demoId)await refresh()
 }
}
async function exclude(person,restore=false){
 const session=demoId
 const result=await request(restore?'restore-target':'exclude',{id:person.uid})
 if(result&&session===demoId)toast((restore?'已恢复 ':'已排除 ')+person.name,restore?null:()=>{if(session===demoId)exclude(person,true)})
}

function compose(){
 const {selected}=candidates
 const message=$('message').value.trim()
 const n=selected.size
 const sample=view.candidates.find(p=>p.uid===[...selected][0])
 const personalized=message.includes('{昵称}')
 const tooLong=personalized&&view.candidates.some(p=>selected.has(p.uid)&&message.replaceAll('{昵称}',()=>p.name).length>300)
 $('length').textContent=$('message').value.length+' / 300'
 $('sample').hidden=!!message
 $('preview').hidden=!sample||!personalized
 $('preview-text').textContent=sample?message.replaceAll('{昵称}',()=>sample.name):''
 $('preview').classList.toggle('over',!!tooLong)
 $('sender').hidden=!n
 $('sender').textContent=tooLong?'替换昵称后超长':!message?'请填写首条私信':n?'使用 '+(view.account?.name||'绑定账号'):''
 $('send').disabled=busy()||!message||!n||tooLong||!view.account
 $('send-label').textContent=(demoId?'模拟关注并私信':'关注并私信')+(n?' · '+n:'')
 $('send').title=message&&n?(demoId?'仅模拟操作':'直接关注并发送给已选的 '+n+' 人'):'请勾选站长并填写首条私信'
}
$('message').oninput=()=>{
 const input=$('message')
 if(/[\r\n]/.test(input.value))input.value=input.value.replace(/[\r\n]+/g,' ')
 save()
 compose()
}
$('sample').onclick=()=>{
 $('message').value='你好，{昵称}，看到你在评论区提到了 API 中转站，方便交流一下站点运营吗？'
 $('message').oninput()
 $('message').focus()
}
$('nickname').onclick=()=>{
 const node=$('message')
 if(node.value.length-node.selectionEnd+node.selectionStart+4>300)return toast('文案已接近 300 字')
 node.setRangeText('{昵称}',node.selectionStart,node.selectionEnd,'end')
 node.focus()
 node.oninput()
}
$('send').onclick=async()=>{
 if($('send').disabled)return
 const ids=[...candidates.selected]
 const message=$('message').value.trim()
 await request('send',{message,ids,accountId:view.account.id,revision:view.revision})
}

function showSettings(method=$('method').value){
 for(const [k,v] of Object.entries(settings))$(k).value=v
 $('settings-method').value=method
 $('settings-error').textContent=''
 settingsFields()
 $('settings').showModal()
}
function settingsFields(){
 const ai=$('settings-method').value==='ai'
 $('ai-settings').hidden=!ai
 $('local-settings').hidden=ai
 $('endpoint').disabled=!ai
}
$('settings-method').onchange=settingsFields
$('model-settings').onclick=()=>showSettings()
$('settings-form').onsubmit=event=>{
 event.preventDefault()
 const next=readSettings()
 if($('settings-method').value==='ai'){
  let url
  try{url=new URL(next.endpoint)}catch{}
  if(!url||url.protocol!=='https:'||url.search||url.hash||url.username||url.password||!next.key||!next.model){
   $('settings-error').textContent='请填写 HTTPS 接口地址、模型名称和 API Key'
   return
  }
 }
 settings=next
 $('method').value=$('settings-method').value
 save()
 $('settings').close()
 toast('筛选设置已保存')
}
$('method').onchange=()=>{
 if($('method').value==='ai'&&!settings.key){
  $('method').value='local'
  showSettings('ai')
 }else save()
}
$('commentScope').onchange=save
if('Notification' in window&&Notification.permission==='default'){
 $('notify').hidden=false
 $('notify').onclick=async()=>{await Notification.requestPermission();$('notify').hidden=true}
}
function analysisConfig(){
 if(demoId||$('method').value==='local')return {}
 const {key,model,endpoint,examples}=settings
 if(!key){
  showSettings('ai')
  $('key').focus()
  return null
 }
 return {ai:{endpoint,model,key},examples}
}

// Parse once per edit. Polling progress must not re-scan a long paste.
let pasted=null,links=[],readyLinks=[],duplicateCount=0,invalidCount=0
function updateLinks(){
 const raw=$('input').value
 if(raw!==pasted){
  pasted=raw
  const hasText=!!raw.trim()
  $('clear').hidden=!hasText
  $('paste').hidden=hasText
  $('link-count').hidden=!hasText
  links=[]
  if(hasText){
   try{links=videoLinkQueue(raw)}catch{}
  }
  readyLinks=links.filter(item=>item.status==='queued')
  duplicateCount=links.filter(item=>item.status==='duplicate').length
  invalidCount=links.length-duplicateCount-readyLinks.length
  $('link-count').textContent=links.length?[
   readyLinks.length+' 条有效',duplicateCount?duplicateCount+' 条重复':'',invalidCount?invalidCount+' 条需核对':''
  ].filter(Boolean).join(' · '):'未发现有效链接'
  $('link-count').classList.toggle('invalid',hasText&&!readyLinks.length)
 }
 const valid=readyLinks.length
 $('start-label').textContent=activeScreen()?'筛选中…':demoId?'重新演示筛选':mode==='links'&&valid>1?'筛选 '+valid+' 条作品':'开始筛选'
 return valid
}

const linkPageSize=40
let linkFilter='all',linkPage=0
function renderLinkPage(){
 const groups={all:links,queued:readyLinks,duplicate:links.filter(x=>x.status==='duplicate'),failed:links.filter(x=>x.status==='failed')}
 const labels={all:'全部',queued:'有效',duplicate:'重复',failed:'需核对'}
 for(const button of all('[data-link-filter]')){
  const group=button.dataset.linkFilter
  button.textContent=labels[group]+' '+groups[group].length
  button.setAttribute('aria-pressed',String(linkFilter===group))
  button.disabled=groups[group].length===0
 }
 const items=groups[linkFilter]
 const first=linkPage*linkPageSize
 const list=$('parsed-items')
 list.replaceChildren()
 for(const item of items.slice(first,first+linkPageSize)){
  const row=el('li','line'),body=el('div','grow')
  const kind=item.short?'短链':item.url?.includes('/note/')?'图文':'视频'
  body.append(el('strong','',item.url||item.label))
  if(item.detail)body.append(el('p','',item.detail))
  row.append(el('span','ordinal',item.number),body,el('span','badge '+(item.status==='failed'?'review':item.status==='duplicate'?'muted':'confirmed'),item.status==='queued'?kind:labels[item.status]))
  list.append(row)
 }
 list.scrollTop=0
 $('link-info').textContent=!links.length?'请复制含有作品网址的分享文字，只有口令或昵称无法定位作品。':
  readyLinks.some(item=>item.short)?'短链打开后核对作品编号，相同作品只读一次。':
  readyLinks.length?'只读取有效链接。':'请检查网址是否完整，主页和直播链接无法用于读取作品评论。'
 $('link-pages').hidden=items.length<=linkPageSize
 $('link-page').textContent=(linkPage+1)+' / '+Math.ceil(items.length/linkPageSize)
 $('prev-link').disabled=!linkPage
 $('next-link').disabled=first+linkPageSize>=items.length
 $('clean-links').disabled=!readyLinks.length||busy()
 $('clean-links').textContent='只保留 '+readyLinks.length+' 条有效链接'
}
$('link-count').onclick=()=>{
 updateLinks()
 linkFilter=invalidCount&&!readyLinks.length?'failed':'all'
 linkPage=0
 renderLinkPage()
 $('link-preview').showModal()
}
for(const btn of all('[data-link-filter]'))btn.onclick=()=>{
 linkFilter=btn.dataset.linkFilter
 linkPage=0
 renderLinkPage()
}
$('prev-link').onclick=()=>{linkPage--;renderLinkPage()}
$('next-link').onclick=()=>{linkPage++;renderLinkPage()}
const cleanLinks=()=>readyLinks.map(item=>item.url).join('\n')
$('clean-links').onclick=()=>{
 if(busy()||!readyLinks.length)return
 const before=$('input').value,after=cleanLinks()
 $('link-preview').close()
 $('input').value=after
 $('input').oninput()
 toast('已整理 '+readyLinks.length+' 条链接',()=>{
  if($('input').value!==after||busy())return toast('输入内容或任务已变化，未覆盖当前内容')
  $('input').value=before
  $('input').oninput()
 })
}
$('input').oninput=()=>{save();updateLinks();error()}
$('input').onkeydown=e=>{if(e.key==='Enter'&&(e.metaKey||e.ctrlKey))$('search').requestSubmit()}
$('paste').onclick=async()=>{
 try{
  const value=await navigator.clipboard.readText()
  if(value){$('input').value=value;$('input').oninput()}
  else toast('剪贴板为空')
 }catch{toast('请使用系统粘贴快捷键')}
 $('input').focus()
}
$('clear').onclick=()=>{$('input').value='';$('input').oninput();$('input').focus()}
let tabRequest=0
async function refreshTabs(){
 const id=++tabRequest
 tabId=''
 const list=$('tab-list')
 list.textContent='正在读取窗口…'
 try{
  const tabs=await api('tabs')
  if(id!==tabRequest||demoId)return
  list.replaceChildren()
  if(!tabs.length){
   tabId=''
   list.append(el('p','','请在专用抖音窗口打开一条视频'),button('前往抖音',()=>request('open'),'text-btn','external'))
   return
  }
  const unique=[...new Map(tabs.map(tab=>[tab.id,tab])).values()]
  tabId=tabs.find(tab=>tab.visible)?.id||unique.find(tab=>tab.id===tabId)?.id||unique[0].id
  for(const tab of unique){
   const row=el('label','line')
   const input=el('input')
   input.type='radio'
   input.name='video'
   input.checked=tabId===tab.id
   input.onchange=()=>tabId=tab.id
   row.append(input,el('span','',tab.title||'作品 '+tab.id))
   list.append(row)
  }
 }catch(e){tabId='';list.textContent=e.message}
}
function switchMode(value){
 mode=value
 $('append-option').hidden=!!demoId||!view.canAppend||mode!=='links'
 for(const btn of all('[data-mode]'))btn.setAttribute('aria-pressed',String(btn.dataset.mode===value))
 $('link-box').hidden=demoId!==''||mode!=='links'
 $('tab-box').hidden=demoId!==''||mode!=='current'
 if(mode==='current'&&!demoId)refreshTabs()
 updateLinks()
}
for(const btn of all('[data-mode]'))btn.onclick=()=>switchMode(btn.dataset.mode)
$('refresh-tabs').onclick=refreshTabs
$('search').onsubmit=async event=>{
 event.preventDefault()
 if(busy())return
 if(demoId)return request('link-queue')
 if(mode==='links'&&!updateLinks()){
  error('请粘贴有效的抖音视频链接或分享文案')
  $('input').focus()
  return
 }
 if(mode==='current'&&!tabId){
  await refreshTabs()
  if(!tabId)return error('请先在专用抖音窗口打开视频，再点刷新')
 }
 const args=analysisConfig()
 if(!args)return
 args.commentScope=$('commentScope').value
 if(mode==='links')await request('link-queue',{...args,links:cleanLinks(),append:view.canAppend&&$('append').checked,revision:view.revision})
 else await request('current',{...args,videoId:tabId})
}
$('resume-links').onclick=()=>{
 const args=analysisConfig()
 if(args)request('resume-links',args)
}
$('retry-analysis').onclick=()=>showDetails(true)
$('reanalyze').onclick=()=>{
 const videoId=$('analysis-video').value
 const analysisId=$('analysis-video').dataset.snapshot
 $('details').close()
 const args=analysisConfig()
 if(args)request('retry-analysis',{...args,analysisId,videoId,revision:view.revision})
}
$('open').onclick=()=>{
 if(!view.browserOpen&&!view.account)return request('open')
 $('account-menu').hidden=!$('account-menu').hidden
}
$('show-browser').onclick=()=>{$('account-menu').hidden=true;request('open')}
$('verify').onclick=()=>{$('account-menu').hidden=true;request('verify')}
document.addEventListener('click',event=>{if(!event.target.closest('#account-area'))$('account-menu').hidden=true})
document.addEventListener('keydown',event=>{if(event.key==='Escape')$('account-menu').hidden=true})
$('stop').onclick=()=>request('stop')
$('resume').onclick=()=>request('resume',{id:view.pause?.id})
function account(){
 const menu=view.browserOpen||!!view.account
 const name=view.account?.name
 $('account').textContent=name|| (view.browserOpen?'抖音窗口':'打开抖音')
 $('open').setAttribute('aria-label',menu?'抖音账号菜单':'打开抖音')
 $('account-chevron').hidden=!menu
 $('account-status').textContent=view.verified?'上次核验 · '+name:view.browserOpen?'登录后可核验当前账号':'抖音窗口未打开'
 $('open').classList.toggle('verified',view.verified)
 $('open').disabled=!connected||(!menu&&busy())
 $('verify').disabled=$('show-browser').disabled=busy()
}
function renderActivity(){
 const {task,outcome,phase,modelProgress,delivery,pause}=view
 const done=outcome?.state==='done'
 const failed=outcome?.state==='error'
 const inactive=!task&&(!outcome||dismissed===outcome.id)
 const showResult=outcome?.phase==='delivery'||outcome?.phase==='account'||!done
 $('activity').hidden=!task&&(inactive||!showResult)
 $('activity').className='banner'+(failed?' error':done?' success':'')
 $('activity-icon').classList.toggle('spin',!!task&&!pause)
 drawIcon($('activity-icon'),task?(pause?'pause':'loader'):failed?'alert':done?'done':'pause')
 $('status').textContent=view.status||task||''
 $('stop').hidden=!task
 $('stop').disabled=pending
 $('dismiss').hidden=!!task
 $('view-records').hidden=$('desk').hidden||outcome?.phase!=='delivery'
 $('resume-links').hidden=!view.canResumeLinks
 $('retry-analysis').hidden=!!task||!view.analysisReady||done||outcome?.phase!=='screen'
 $('retry-analysis').textContent=view.resumeAI?'继续筛选':'重新筛选'
 $('pause').hidden=!pause
 $('resume').disabled=pending||!pause
 $('signal').textContent=pause?.text||''
 document.title=pause?'等待处理 · 拾言':demoId?'离线演示 · 拾言':'拾言 · 站长筛选'
 if(pause&&pause.id!==pauseId&&'Notification' in window&&Notification.permission==='granted'){
  try{new Notification('拾言任务已暂停',{body:pause.text,tag:'douyin-desk-pause'})}catch{}
 }
 pauseId=pause?.id||''
 const bar=$('progress')
 const progress=modelProgress||delivery
 bar.hidden=!progress
 if(progress){
  bar.max=progress.total
  bar.value=progress.done
  if(modelProgress){
   $('status').textContent+=' · '+progress.done+' / '+progress.total+' 批'
   if(progress.reused)$('status').textContent+=' · 已复用 '+progress.reused+' 批'
   if(progress.matched)$('status').textContent+=' · 已选出 '+progress.matched+' 人'
  }
 }
}
const labels={queued:'待处理',reading:'读取中',done:'已读取',empty:'暂无评论',duplicate:'已去重',failed:'读取失败'}
function linkItems(){
 if(view.linkQueue.length)return view.linkQueue
 return view.videos.map(v=>({...v,status:v.read||v.replyRead?'done':'empty',url:'https://www.douyin.com/'+(v.kind==='note'?'note':'video')+'/'+v.id}))
}
function sourceList(list){
 list.replaceChildren()
 const items=linkItems()
 const lookup=new Map(view.videos.map(video=>[video.id,video]))
 const inProgress=activeScreen()&&list===$('link-queue')
 const activeIndex=items.findIndex(item=>item.status==='reading')
 // Keep the live list small even when a paste contains thousands of items.
 const first=inProgress?Math.max(0,activeIndex===-1?view.videos.length-8:activeIndex-2):0
 const current=inProgress?items.slice(first,first+14):items
 if(inProgress&&items.length>current.length)list.append(el('li','muted','显示第 '+(first+1)+'–'+(first+current.length)+' 条，共 '+items.length+' 条'))
 for(const [index,item] of current.entries()){
  const row=el('li','line')
  const text=el('div','grow')
  const title=item.title||item.label||(demoId?'演示视频 '+(index+1):item.url)
  text.append(item.url&&!demoId?external(item.url,title):el('strong','',title))
  const video=lookup.get(item.id)
  const end={end:'已读至末尾',loaded:'仅读取已加载内容','no-growth':'未再加载新评论','no-scroll':'未找到可滚动的评论区'}
  const levels=inProgress?[]:view.candidates.filter(p=>p.sources.some(source=>source.id===item.id))
  const counts=['confirmed','possible','clue'].map(level=>levels.filter(p=>p.level===level).length)
  const detail=[typeof item.read==='number'?item.read+' 条评论 · '+(item.replyRead||0)+' 条回复':'',end[video?.readState],item.detail].filter(Boolean)
  if(!activeScreen()&&item.id&&view.resultVideos.some(v=>v.id===item.id))detail.push('明确 '+counts[0]+' / 疑似 '+counts[1]+' / 其他 '+counts[2])
  if(detail.length)text.append(el('p','',detail.join(' · ')))
  row.append(el('span','ordinal',first+index+1),text,el('span','badge '+(item.status==='done'?'confirmed':item.status==='failed'?'review':'muted'),labels[item.status]))
  list.append(row)
 }
}
function summary(videos){
 const count=videos.reduce((n,v)=>n+(v.read||0)+(v.replyRead||0),0)
 return videos.length+' 条作品 · '+count+' 条评论与回复'
}
function refreshScope(){
 const videoId=$('analysis-video').value
 const videos=(view.analysisVideos||view.videos).filter(v=>!videoId||v.id===videoId)
 const count=videos.reduce((n,v)=>n+(v.read||0)+(v.replyRead||0),0)
 const ai=$('method').value==='ai'
 const resume=ai&&view.resumeAI?.scope===videoId?view.resumeAI:null
 const method=ai?'AI':'本地'
 $('reanalyze').textContent=resume?'继续 AI 筛选 · 已完成 '+resume.done+'/'+resume.total+' 批':method+' 重筛 · '+count+' 条发言'
}
function showDetails(retry=false){
 const videos=view.analysisVideos?.length?view.analysisVideos:view.videos
 const requested=retry===true&&view.resumeAI?view.resumeAI.scope:$('video-filter').value||view.analysisScope||''
 const selector=$('analysis-video')
 selector.replaceChildren(new Option('全部已读作品',''),...videos.map((v,i)=>new Option('作品 '+(i+1)+' · '+(v.title||v.id),v.id)))
 selector.value=videos.some(v=>v.id===requested)?requested:''
 selector.dataset.snapshot=view.analysisId||''
 $('details-summary').textContent=summary(view.resultVideos.length?view.resultVideos:view.videos)+(view.scanned!=null?' · '+view.scanned+' 位评论者':'')+(view.method==='ai'?' · AI 识别':view.method?' · 本地规则':'')
 sourceList($('details-list'))
 const stat=view.aiSummary
 $('model-summary').hidden=!stat
 $('model-summary').textContent=stat?['AI 选出 '+stat.selected+' 人',stat.rejected?'未通过证据校验 '+stat.rejected+' 条':'',stat.reused?'复用 '+stat.reused+' 批':''].filter(Boolean).join(' · '):''
 $('reanalyze').hidden=!view.analysisReady||busy()
 $('analysis-range').hidden=$('reanalyze').hidden||videos.length<2
 refreshScope()
 $('details').showModal()
}
$('analysis-video').onchange=refreshScope
$('source-details').onclick=$('source-summary').onclick=()=>showDetails()

let commentRequest=0,commentPage=0,commentTimer
async function loadComments(page=0){
 const id=++commentRequest,revision=view.revision
 const query=$('comment-keyword').value.trim()
 const videoId=$('comment-video').value
 $('prev-page').disabled=$('next-page').disabled=true
 try{
  const {rows,total,size}=await api('comments',{revision,page,query,videoId})
  if(id!==commentRequest||revision!==view.revision||!$('comments').open)return
  commentPage=page
  const results=$('comment-rows')
  results.replaceChildren()
  for(const {uid,name,index,source,level,locked} of rows){
   const row=el('article','raw-comment')
   const header=el('div','between')
   const info=el('div','line')
   const video=view.videos.findIndex(v=>v.id===source.id)
   info.append(el('b','',name),el('small','',(video>=0?'作品 '+(video+1)+' · ':'')+source.role))
   header.append(info)
   if(locked||level&&level!=='clue')header.append(el('small','',locked?'已有记录':'已在候选'))
   else{
    const add=button('加入候选',async()=>{
     add.disabled=true
     try{
      const result=await api('include-comment',{id:uid,index,revision})
      if(result.added)toast('已加入候选，尚未勾选')
      await refresh()
      if($('link-preview').open&&next.task)$('link-preview').close()
  if($('comments').open)await loadComments(commentPage)
     }catch(e){$('comment-total').textContent=e.message;add.disabled=false}
    },'text-btn','plus')
    header.append(add)
   }
   row.append(header)
   if(source.parentText)row.append(el('p','parent','回复「'+source.parentText+'」'))
   row.append(el('p','',source.text))
   results.append(row)
  }
  if(!rows.length)results.append(el('p','empty compact','没有匹配的评论'))
  if(page!==Number(results.dataset.page)||results.dataset.query!==query||results.dataset.video!==videoId)results.scrollTop=0
  results.dataset.page=page
  results.dataset.query=query
  results.dataset.video=videoId
  $('comment-total').textContent=total+' 条'+(total>size?' · 第 '+(page+1)+' / '+Math.ceil(total/size)+' 页':'')
  $('prev-page').disabled=!page
  $('next-page').disabled=(page+1)*size>=total
 }catch(e){if(id===commentRequest)$('comment-total').textContent=e.message}
}
$('review-comments').onclick=()=>{
 $('comment-keyword').value=''
 $('comment-video').replaceChildren(new Option('全部作品',''),...view.videos.map((v,i)=>new Option('作品 '+(i+1)+' · '+(v.title||v.id),v.id)))
 $('comment-video').value=$('video-filter').value||view.analysisScope||''
 $('comment-video').hidden=view.videos.length<2||!!view.analysisScope
 $('comment-rows').replaceChildren()
 $('comment-total').textContent='读取中…'
 $('comments').showModal()
 $('comment-keyword').focus()
 loadComments()
}
$('comment-keyword').oninput=()=>{
 clearTimeout(commentTimer)
 commentRequest++
 commentTimer=setTimeout(()=>loadComments(),180)
}
$('comment-video').onchange=()=>loadComments()
for(const shortcut of all('[data-term]'))shortcut.onclick=()=>{
 $('comment-keyword').value=shortcut.dataset.term
 loadComments()
}
$('prev-page').onclick=()=>loadComments(commentPage-1)
$('next-page').onclick=()=>loadComments(commentPage+1)
$('comments').onclose=()=>{clearTimeout(commentTimer);commentRequest++;$('comment-rows').replaceChildren()}
function render(){
 const active=busy(),reading=activeScreen()
 account()
 renderActivity()
 for(const field of $('search').querySelectorAll('button:not(#source-details),select,textarea,input'))field.disabled=active||(!!demoId&&field.id!=='start')
 $('message').disabled=$('sample').disabled=$('nickname').disabled=view.phase==='delivery'||pending
 $('model-settings').hidden=$('account-area').hidden=!!demoId
 $('exit-demo').hidden=$('demo-bar').hidden=$('demo-videos').hidden=!demoId
 $('exit-demo').disabled=pending
 $('mode').hidden=!!demoId
 $('append-option').hidden=!!demoId||!view.canAppend||mode!=='links'
 $('append-label').textContent='保留已读的 '+view.resultVideos.length+' 条作品'
 if(!view.canAppend)$('append').checked=false
 $('demo').hidden=!!demoId||!!view.resultVideos.length||view.outcome?.state==='error'
 $('demo').disabled=active
 const hasPeople=!!view.candidates.length
 $('welcome').hidden=hasPeople||reading
 $('reading').hidden=!reading
 $('results').hidden=$('toolbar').hidden=!hasPeople||reading
 $('source-details').hidden=!linkItems().length||reading||!!view.resultVideos.length
 $('source-summary').hidden=!view.resultVideos.length||reading
 const failures=view.linkQueue.filter(item=>item.status==='failed').length
 const previous=view.outcome?.phase==='screen'&&view.outcome.state!=='done'
 $('source').textContent=previous?'上次结果 · '+summary(view.resultVideos):summary(view.resultVideos)+(failures?' · '+failures+' 条失败':'')
 $('source-summary').classList.toggle('invalid',!!failures||previous)
 const completed=view.resultVideos.length>0
 const failedRead=view.outcome?.phase==='screen'&&view.outcome.state==='error'
 $('empty-title').textContent=completed?'未发现明确的经营线索':failedRead?'筛选未完成':'等待筛选'
 $('empty-text').textContent=completed?(view.scanned?'已筛选 '+view.scanned+' 位评论者，可查阅原文或更换筛选方式':'请检查作品是否有可读取的评论'):failedRead?'检查登录状态、视频链接和筛选设置后重试':'添加视频，从评论和回复中找到中转站站长'
 $('review-comments').hidden=!view.analysisReady||!!demoId||reading
 $('review-comments').disabled=active
 const queue=JSON.stringify([view.linkQueue,view.videos,view.readProgress,reading])
 if(queue!==lastQueue){
  lastQueue=queue
  sourceList($('link-queue'))
  const live=view.readProgress
  $('read-summary').textContent=live?[live.people+' 位评论者',live.matched?'初步命中 '+live.matched+' 人':''].filter(Boolean).join(' · '):''
  $('live').hidden=!live?.samples.length
  $('live-samples').replaceChildren(...(live?.samples||[]).map(sample=>{
   const node=el('div','line')
   node.append(el('span','badge muted',sample.kind),el('p','',sample.text))
   return node
  }))
 }
 const key=JSON.stringify([view.phase,view.revision,view.candidates,view.history,view.excluded,view.queue,view.watching,active,demoId])
 if(key!==lastList){
  lastList=key
  records.render(view,active,isDemo())
  candidates.render(view,active,isDemo())
 }
 if(reading)$('total').textContent='…'
 compose()
 updateLinks()
}

function resetView(){
 lastList=lastQueue=dismissed=screenId=''
 records.reset()
 candidates.reset()
 $('toast').hidden=true
 changeView('desk')
 view=blank()
 error()
}
$('demo').onclick=async()=>{
 if(busy()||demoId)return
 pending=true
 ++requestId
 clearTimeout(poll)
 $('demo').disabled=true
 try{
  const data=await api('demo/start')
  realDraft={message:$('message').value,method:$('method').value,scope:$('commentScope').value,mode}
  demoId=data.id
  resetView()
  $('method').value='local'
  $('commentScope').value='all'
  $('message').value='你好，{昵称}，想和你交流一下 API 中转站的运营经验，方便聊聊吗？'
  $('demo-videos').replaceChildren(...data.titles.map((title,i)=>{
   const row=el('div','line')
   row.append(el('span','ordinal',i+1),el('span','',title))
   return row
  }))
  switchMode('links')
 }catch(e){error(e.message)}
 finally{pending=false;await refresh()}
}
$('exit-demo').onclick=async()=>{
 if(pending||!demoId)return
 ++requestId
 clearTimeout(poll)
 pending=true
 const session=demoId
 try{await api('exit',{},session)}catch{}
 demoId=''
 resetView()
 $('method').value=realDraft.method
 $('commentScope').value=realDraft.scope
 $('message').value=realDraft.message
 switchMode(realDraft.mode)
 pending=false
 await refresh()
}
refresh()

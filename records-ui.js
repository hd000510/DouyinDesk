import {$,el,avatar,profile,button,checkbox,recordBadge,promptAction,waiting,timestamp,icon} from './desk-ui.js'

const filters=[
 ['全部',()=>true],['已发送',status=>status==='sent'],['等回关',waiting],
 ['待核对',status=>status==='review'],['未提交',status=>status==='retry_dm'],['无法私信',status=>status==='unavailable']
]
function empty(parent,title,symbol){
 const node=el('div','empty compact')
 node.append(icon(symbol),el('p','',title))
 parent.append(node)
}

export function createRecords({request,exclude}){
 let view,filter=0,busy,demo,visible=[],retryIds=new Set(),pending=[]
 const excluded=uid=>view.excluded.some(person=>person.uid===uid)
 function reset(){
  filter=0
  retryIds.clear()
  $('history-search').value=$('excluded-search').value=''
 }
 function retry(jobs){
  const ids=jobs.map(job=>job.person.uid)
  promptAction('重试首条私信','只重试以下未提交的私信，沿用原文案。','重试 '+jobs.length+' 人',jobs,async()=>{
   if(await request('retry-dm-batch',{ids}))retryIds.clear()
  })
 }
 function review(job,row){
  const actions=el('div','line review-actions')
  const choices=[
   ['sent','已发出','会把这条记录标为已发送。'],
   ['retry_dm','已关注，未提交私信','之后可手动重试私信。'],
   ['waiting_return','等待回关','已关注，确认未发出私信，对方回关后可补发。'],
   ['untouched','均未操作','仅在确认没有关注或发送时移除此条记录，之后可重新勾选。']
  ]
  for(const [result,label,explain] of choices){
   if(excluded(job.person.uid)&&result!=='sent')continue
   const choice=button(label,()=>promptAction('核对为「'+label+'」','请先核对抖音主页和会话。'+explain,'确认',[job],
    ()=>request('resolve',{id:job.person.uid,result})),'outline')
   choice.disabled=busy
   actions.append(choice)
  }
  row.append(actions)
 }
 function syncRetry(){
  const ids=new Set(visible.map(job=>job.person.uid))
  for(const uid of retryIds)if(!ids.has(uid))retryIds.delete(uid)
  $('retry-controls').hidden=!visible.length
  $('retry-select-all').checked=visible.length>0&&retryIds.size===visible.length
  $('retry-select-all').indeterminate=retryIds.size>0&&retryIds.size<visible.length
  $('retry-select-all').disabled=busy
  $('retry-batch').disabled=busy||!retryIds.size
  $('retry-batch').textContent='重试私信'+(retryIds.size?' · '+retryIds.size:'')
 }
 function renderHistory(){
  const jobs=[...view.queue].sort((a,b)=>b.updated-a.updated)
  const parent=$('queue')
  const keyword=$('history-search').value.trim().toLowerCase()
  const matching=jobs.filter(job=>filters[filter][1](job.status)&&[job.person.name,job.message].some(v=>v?.toLowerCase().includes(keyword)))
  visible=matching.filter(job=>job.status==='retry_dm'&&!excluded(job.person.uid))
  syncRetry()
  pending=jobs.filter(job=>waiting(job.status)&&!excluded(job.person.uid))
  $('return').hidden=!pending.length
  $('return').disabled=busy
  $('watch-stop').hidden=!view.watching||!!view.task
  $('history-filters').replaceChildren(...filters.map(([label,match],index)=>{
   const node=button(label,()=>{filter=index;retryIds.clear();renderHistory()},'')
   node.append(el('span','',jobs.filter(job=>match(job.status)).length))
   node.setAttribute('aria-pressed',String(filter===index))
   return node
  }))
  parent.replaceChildren()
  if(!matching.length)empty(parent,jobs.length?'没有匹配的联系记录':'还没有联系记录','clock')
  for(const job of matching){
   const {person,status,detail,message,updated}=job
   const row=el('article','record')
   const head=el('div','line record-head')
   const body=el('div','grow')
   const blocked=excluded(person.uid)
   if(status==='retry_dm'&&!blocked){
    const check=checkbox('勾选重试 '+person.name,retryIds.has(person.uid),checked=>{
     if(checked)retryIds.add(person.uid)
     else retryIds.delete(person.uid)
     syncRetry()
    })
    check.disabled=busy
    head.append(check)
   }
   head.append(el('strong','',person.name),recordBadge(status),el('small','',timestamp(updated)))
   if(blocked)head.append(el('small','','已排除'))
   body.append(head,el('p','record-detail',detail))
   if(message)body.append(el('p','record-message',message))
   if(status==='review')review(job,body)
   const tools=el('div','line record-tools')
   if(status==='retry_dm'&&!blocked){
    const resend=button('重试私信',()=>retry([job]),'outline')
    resend.disabled=busy
    tools.append(resend)
   }
   if(!demo)tools.append(profile(person))
   if(!blocked)tools.append(button('排除',()=>exclude(person),'text-btn subtle'))
   row.append(avatar(person),body,tools)
   parent.append(row)
  }
 }
 function renderExcluded(){
  $('excluded-count').textContent=view.excluded.length
  const keyword=$('excluded-search').value.trim().toLowerCase()
  const list=$('excluded-list')
  list.replaceChildren()
  const matches=view.excluded.filter(person=>person.name.toLowerCase().includes(keyword))
  if(!matches.length)empty(list,keyword?'没有匹配的账号':'还没有排除的账号','userX')
  for(const person of matches){
   const row=el('article','record')
   const body=el('div','grow')
   body.append(el('strong','',person.name),el('p','record-detail',timestamp(person.updated)+' 排除'))
   row.append(avatar(person),body)
   if(!demo)row.append(profile(person))
   row.append(button('恢复',()=>exclude(person,true),'outline'))
   list.append(row)
  }
 }
 $('history-search').oninput=()=>{if(view)renderHistory()}
 $('excluded-search').oninput=()=>{if(view)renderExcluded()}
 $('retry-select-all').onchange=()=>{
  retryIds.clear()
  if($('retry-select-all').checked)for(const job of visible)retryIds.add(job.person.uid)
  renderHistory()
 }
 $('retry-batch').onclick=()=>retry(visible.filter(job=>retryIds.has(job.person.uid)))
 $('return').onclick=()=>{
  const ids=pending.map(job=>job.person.uid)
  promptAction('检查回关并补发','仅向已核实互关的账号补发原私信。','检查 '+ids.length+' 人',pending,
   watch=>request('return',{watch,ids}),!demo)
 }
 $('watch-stop').onclick=()=>request('stop')
 return {reset,render(state,isBusy,isDemo){
  view=state
  demo=isDemo
  busy=isBusy
  $('record-count').hidden=!view.queue.length
  $('record-count').textContent=view.queue.length
  renderHistory()
  renderExcluded()
 }}
}

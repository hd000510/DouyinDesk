import {$,all,el,avatar,profile,highlight,external,icon,button,checkbox,recordBadge} from './desk-ui.js'

export function createCandidates({exclude,onSelection}){
 const selected=new Set(),expanded=new Set()
 let filter='all',view,busy,demo,visible=[],records,choices
 const locked=uid=>Object.hasOwn(view.history,uid)||records.has(uid)
 function reset(){
  selected.clear()
  expanded.clear()
  filter='all'
  $('query').value=''
  $('video-filter').value=''
  $('result-scroll').scrollTop=0
 }
 function changeFilter(next){
  filter=next
  $('result-scroll').scrollTop=0
  renderList()
 }
 function select(uid,checked){
  if(checked)selected.add(uid)
  else selected.delete(uid)
  if(filter==='selected'&&!checked)renderList()
  else sync()
 }
 function sync(){
  const chosen=visible.filter(p=>selected.has(p.uid)).length
  const selectAll=$('select-all')
  selectAll.checked=visible.length>0&&chosen===visible.length
  selectAll.indeterminate=chosen>0&&chosen<visible.length
  selectAll.disabled=busy||!visible.length
  selectAll.setAttribute('aria-label','全选当前筛选的 '+visible.length+' 人')
  $('count').textContent=selected.size
  $('selected-summary').disabled=!selected.size
  $('clear-selection').hidden=!selected.size||busy
  document.querySelector('[data-filter="selected"] span').textContent=selected.size
  for(const [uid,row] of choices){
   const checked=selected.has(uid)
   row.check.checked=checked
   row.node.classList.toggle('chosen',checked)
  }
  onSelection()
 }
 function details(person,section){
  const meta=el('div','between meta')
  const tools=el('div','line')
  if(!demo)tools.append(profile(person))
  tools.append(button('排除此人',()=>exclude(person),'text-btn subtle','userX'))
  meta.append(el('b','',person.reason),tools)
  section.append(meta)
  if(person.bio)section.append(el('p','bio',person.bio))
  for(const source of person.sources){
   const item=el('div','evidence')
   const title=source.title||'作品 '+source.id
   const url='https://www.douyin.com/'+(source.kind==='note'?'note':'video')+'/'+encodeURIComponent(source.id)
   const header=el('div','line')
   header.append(el('span','role',source.role),demo?el('span','',title):external(url,title))
   item.append(header)
   if(source.parentText)item.append(el('p','parent','回复「'+source.parentText+'」'))
   item.append(highlight(source.text,person.evidence))
   section.append(item)
  }
 }
 function renderRow(person){
  const {uid,level,sources}=person
  const node=el('article','person')
  const check=checkbox('勾选 '+person.name,selected.has(uid),checked=>select(uid,checked))
  check.disabled=busy||locked(uid)
  choices.set(uid,{node,check})
  const hit=el('label','check-area')
  hit.append(check)
  const main=el('button','person-main')
  const copy=el('span','person-text')
  const head=el('span','line')
  head.append(el('strong','',person.name),el('span','badge '+level,level==='confirmed'?'明确':level==='clue'?'线索':'疑似'))
  if(person.kind)head.append(el('small','match-kind',person.kind))
  if(records.has(uid))head.append(recordBadge(records.get(uid).status))
  else if(Object.hasOwn(view.history,uid))head.append(el('span','badge muted','已联系'))
  const matched=sources[person.sourceIndex]||sources.find(s=>s.text.includes(person.evidence))||sources[0]
  copy.append(head,highlight(matched?.text||person.evidence,person.evidence))
  const amount=el('span','comment-count')
  amount.append(icon('message'),document.createTextNode(String(sources.length)))
  amount.title=sources.length+' 条相关发言'
  main.append(avatar(person),copy,amount,icon('down'))
  main.setAttribute('aria-label','查看 '+person.name+' 的评论依据')
  const section=el('div','evidence-list')
  function toggle(visible){
   main.setAttribute('aria-expanded',String(visible))
   section.hidden=!visible
   if(visible&&!section.childNodes.length)details(person,section)
  }
  main.onclick=()=>{
   if(expanded.has(uid))expanded.delete(uid)
   else expanded.add(uid)
   toggle(expanded.has(uid))
  }
  toggle(expanded.has(uid))
  node.append(hit,main,section)
  return node
 }
 function renderList(){
  if(!view)return
  const query=$('query').value.toLowerCase().trim()
  const video=$('video-filter').value
  const match=view.candidates.filter(person=>person.sources.some(source=>
   (!video||source.id===video)&&(!query||[person.name,source.text,source.title].some(t=>t?.toLowerCase().includes(query)))))
  const extra=document.querySelector('[data-filter=clue]')
  extra.hidden=!view.candidates.some(p=>p.level==='clue')
  const standard=match.filter(p=>p.level!=='clue')
  $('total').textContent=standard.length
  if(filter==='clue'&&extra.hidden)filter='all'
  document.querySelector('[data-filter=all]').textContent=extra.hidden?'全部':'站长候选'
  $('video-caption').textContent=video?'作品 '+($('video-filter').selectedIndex):'全部作品'
  $('filter-source').title=$('video-filter').selectedOptions[0]?.textContent||'全部作品'
  const list=filter==='all'?standard:match.filter(person=>filter===person.level||filter==='selected'&&selected.has(person.uid))
  for(const btn of all('[data-filter]')){
   btn.setAttribute('aria-pressed',String(btn.dataset.filter===filter))
   if(['confirmed','possible','clue'].includes(btn.dataset.filter))btn.querySelector('span').textContent=match.filter(p=>p.level===btn.dataset.filter).length
  }
  visible=list.filter(p=>!locked(p.uid))
  choices=new Map()
  const result=$('results')
  result.replaceChildren(...list.map(renderRow))
  if(!list.length&&view.candidates.length){
   const empty=el('div','empty compact')
   const onlyClues=filter==='all'&&match.length>0
   empty.append(icon('search'),el('p','',onlyClues?'仅发现报价、供货等线索，未核实站点归属':filter==='selected'&&!selected.size?'尚未勾选站长':'没有匹配的候选人'))
   if(onlyClues)empty.append(button('查看 '+match.length+' 条其他线索',()=>changeFilter('clue')))
   else if(filter==='all'&&!$('review-comments').hidden)empty.append(button('查阅评论',()=>$('review-comments').click()))
   else empty.append(button('查看全部',()=>{$('query').value='';$('video-filter').value='';changeFilter('all')}))
   result.append(empty)
  }
  sync()
 }
 for(const btn of all('[data-filter]'))btn.onclick=()=>changeFilter(btn.dataset.filter)
 $('query').oninput=()=>changeFilter(filter)
 $('video-filter').onchange=()=>changeFilter('all')
 $('select-all').onchange=()=>{
  const checked=$('select-all').checked
  for(const person of visible){
   if(checked)selected.add(person.uid)
   else selected.delete(person.uid)
  }
  if(filter==='selected')renderList()
  else sync()
 }
 $('clear-selection').onclick=()=>{selected.clear();if(filter==='selected')changeFilter('all');else sync()}
 $('selected-summary').onclick=()=>{
  $('query').value=''
  $('video-filter').value=''
  changeFilter('selected')
 }
 return {selected,reset,render(state,isBusy,isDemo){
  if(view?.revision!==state.revision)reset()
  view=state
  demo=isDemo
  busy=isBusy
  records=new Map(view.queue.map(item=>[item.person.uid,item]))
  const people=new Set(view.candidates.map(person=>person.uid))
  for(const uid of selected)if(!people.has(uid)||locked(uid))selected.delete(uid)
  if(filter==='selected'&&!selected.size)filter='all'
  const videos=view.resultVideos
  $('filter-source').hidden=videos.length<2
  const prior=$('video-filter').value
  $('video-filter').replaceChildren(new Option('全部视频',''),...videos.map((v,i)=>new Option((i+1)+'. '+(v.title||v.id),v.id)))
  $('video-filter').value=videos.some(v=>v.id===prior)?prior:''
  renderList()
 }}
}

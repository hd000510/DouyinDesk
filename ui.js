const $=id=>document.getElementById(id)
function add(parent,tag,txt,cls){
 const el=document.createElement(tag)
 if(txt!==undefined)el.textContent=txt
 if(cls)el.className=cls
 parent.append(el)
 return el
}
const glyphs={
 photo:'M3 3h18v18H3zM3 17l6-6 5 5 3-3 4 4M16 7a1.6 1.6 0 1 1 0 3.2A1.6 1.6 0 0 1 16 7',
 search:'M21 21l-5-5 M18 10a8 8 0 1 1-16 0a8 8 0 1 1 16 0',
 send:'M21 3L10 14M21 3l-6 18-5-7-7-5z',
 play:'M8 5v14l11-7z',
 login:'M14 4h5v16h-5M3 12h12m-5-5 5 5-5 5',
 message:'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M7 9h10m-10 4h6',
 pen:'M14 5l5 5M4 20l5-1L21 7l-4-4L5 15zM14 20h7',
 list:'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
}
function icon(name){
 const el=document.createElementNS('http://www.w3.org/2000/svg','svg')
 el.setAttribute('viewBox','0 0 24 24');el.setAttribute('class','icon');el.setAttribute('aria-hidden','true')
 const p=document.createElementNS(el.namespaceURI,'path');p.setAttribute('d',glyphs[name]);el.append(p)
 return el
}
for(const [selector,key] of Object.entries({'#searchHeading':'search','#autoHeading':'play','#templates h2':'pen','#login':'login','#demo':'play','#scan':'search','h1':'list','label[for=commentText]':'message','label[for=dmText]':'send'}))document.querySelector(selector).prepend(icon(key))
async function api(route,b={}){
 const res=await fetch('/'+route,{method:'POST',headers:{'Content-Type':'application/json','X-Desk':'1'},body:JSON.stringify(b)})
 const data=await res.json()
 if(!res.ok)throw Error(data.error||'请求失败')
 return data
}
let view,rows=[],busy=false,loading=false,request=0,keywordSuggestion
const names={comment:'视频评论',dm:'私信',follow:'关注'}
const paceIds=['videoMin','videoMax','scrollMin','scrollMax','rounds']
const optionIds=['autoComment','autoDm','autoFollow']
const getPace=()=>Object.fromEntries(paceIds.map(id=>[id,$(id).value===''?null:Number($(id).value)]))
const getOptions=()=>({comment:$('autoComment').checked,dm:$('autoDm').checked,follow:$('autoFollow').checked,commentText:$('commentText').value.trim(),dmText:$('dmText').value.trim()})
const prefs=['commentText','dmText','limit',...paceIds]
const aiFields=['endpoint','model','goal']
const getAI=()=>Object.fromEntries([...aiFields,'key'].map(id=>[id,$(id).value.trim()]))
function requireAI(){
 const config=getAI()
 if(config.endpoint&&config.model&&config.key)return config
 $('aiSettings').open=true
 $(['endpoint','model','key'].find(id=>!config[id])).focus()
 alert('请在「AI 识别设置」填写接口地址、模型名和 API Key。')
}
let connected=false,picture=null,choosing=false
$('choosePhoto').prepend(icon('photo'))
$('choosePhoto').onclick=()=>$('photo').click()
function showPhoto(next){
 if(picture)URL.revokeObjectURL(picture.url)
 picture=next
 $('thumb').hidden=$('removePhoto').hidden=!next
 if(next)$('thumb').src=next.url
 else $('thumb').removeAttribute('src')
 $('fileInfo').textContent=next?next.name+' · '+next.size:'JPG / PNG / WebP · ≤ 5 MB'
 $('choosePhoto').textContent=next?'换图':'添加图片'
 $('choosePhoto').prepend(icon('photo'))
 for(const row of rows)if(row.picRow&&!row.lock)row.omit=false
 setCounts()
}
$('removePhoto').onclick=()=>showPhoto(null)
$('photo').onchange=async()=>{
 const file=$('photo').files[0]
 $('photo').value=''
 if(!file||busy||loading||choosing)return
 choosing=true;setCounts()
 const url=URL.createObjectURL(file)
 try{
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5242880)throw Error('请选 5 MB 以内的 JPG、PNG 或 WebP 图片。')
  const img=new Image()
  img.src=url
  await img.decode()
  const data=await new Promise((ok,fail)=>{
   const reader=new FileReader()
   reader.onload=()=>ok(reader.result)
   reader.onerror=()=>fail(Error('图片读取失败'))
   reader.readAsDataURL(file)
  })
  showPhoto({url,data,name:file.name,size:Math.max(1,Math.round(file.size/1024))+' KB'})
 }catch(e){URL.revokeObjectURL(url);alert(e.name==='EncodingError'?'图片无法打开，请检查文件。':e.message)}
 finally{choosing=false;setCounts()}
}
function bindPicture(row){
 if(!row.picRow)return
 const on=!!picture&&!row.omit
 row.picRow.hidden=!picture||!!row.lock
 row.thumb.hidden=!on
 if(on&&row.thumb.src!==picture.url)row.thumb.src=picture.url
 if(!on)row.thumb.removeAttribute('src')
 row.picLabel.textContent=on?(row.input.value.trim()?'图文评论':'仅发图片'):'本条不配图'
 row.switchPic.textContent=on?'本条不配图':'使用模板图片'
 row.switchPic.disabled=row.input.disabled||choosing
}

function persist(e){
 if(e?.target.tagName==='TEXTAREA')e.target.value=e.target.value.replace(/[\r\n]+/g,' ')
 for(const kind of ['comment','dm']){
  const value=$(kind+'Text').value
  $(kind+'Count').textContent=value.length+' / '+(kind==='dm'?300:120)
  for(const r of rows)if(r.kind===kind&&!r.custom&&!r.lock)r.input.value=value
 }
 const t=getPace()
 $('paceLabel').textContent=' · '+(t.videoMin??'–')+'–'+(t.videoMax??'–')+' 秒 / '+(t.scrollMin??'–')+'–'+(t.scrollMax??'–')+' 秒'
 if(e){
  try{localStorage.setItem('desk.settings.2',JSON.stringify(Object.fromEntries(prefs.map(id=>[id,$(id).value]))))
   $('persist').textContent='文字已保存在本机浏览器'
  }catch{$('persist').textContent='仅当前页面有效'}
 }
 setCounts()
}
try{
 const stored=JSON.parse(localStorage.getItem('desk.settings.2')||'{}')
 for(const id of prefs)if(typeof stored[id]==='string')$(id).value=stored[id]
}catch{}
for(const id of prefs)$(id).addEventListener('input',persist)
try{
 const savedAI=JSON.parse(localStorage.getItem('desk.ai.settings')||'{}')
 for(const id of aiFields)if(typeof savedAI[id]==='string')$(id).value=savedAI[id]
 if(typeof savedAI.enabled==='boolean')$('aiEnabled').checked=savedAI.enabled
}catch{}
for(const id of [...aiFields,'aiEnabled'])$(id).addEventListener('input',()=>{
 try{localStorage.setItem('desk.ai.settings',JSON.stringify({...Object.fromEntries(aiFields.map(id=>[id,$(id).value])),enabled:$('aiEnabled').checked}))}catch{}
 $('keywordSuggestion').hidden=true
})
for(const id of ['query','terms'])$(id).addEventListener('input',()=>{$('keywordSuggestion').hidden=true})
for(const id of optionIds){$(id).checked=false;$(id).onchange=setCounts}
function setCounts(){
 const selected=rows.filter(r=>r.box.checked&&!r.lock)
 $('counts').textContent=['comment','follow','dm'].map(k=>names[k]+' '+selected.filter(r=>r.kind===k).length).join('　')
 $('activity').textContent=busy||loading?'任务进行中':view?.demo?'仅模拟，不会实际发送':'仅执行勾选项'
 $('preview').disabled=choosing||!connected||busy||loading||view?.partial||!selected.length
 $('preview').textContent=view?.demo?'模拟所选项':'直接执行所选项'
 const opt=getOptions()
 const disabled=choosing||!connected||busy||loading
 $('photo').disabled=$('removePhoto').disabled=$('choosePhoto').disabled=disabled
 $('direct').disabled=disabled||!(opt.comment||opt.follow||opt.dm)
 $('direct').textContent=view?.demo?'模拟自动执行':'搜索并直接执行'
 $('directNote').textContent=view?.demo?'仅运行演示名单，不连接抖音。':'面向本次全部匹配结果，按模板直接执行。'
 for(const id of [...prefs,...optionIds,...aiFields,'query','terms','key','aiEnabled','applyKeywords'])$(id).disabled=disabled
 document.body.classList.toggle('working',busy)
 $('stop').disabled=!busy
 for(const id of ['login','scan','demo','reviewKeywords','inspectStatus'])$(id).disabled=disabled
 for(const r of rows){
  r.box.disabled=!connected||busy||loading||!!view?.partial||!!r.lock
  if(r.input){r.input.disabled=!connected||busy||!!view?.partial||loading||!!r.lock;bindPicture(r)}
 }
}
function action(parent,kind,v,p){
 const id=p?.id||v.id
 const line=kind==='follow'?parent:add(parent,'div',undefined,'line')
 const l=add(line,'label',undefined,'choice')
 const box=add(l,'input');box.type='checkbox'
 const title=add(l,'span',names[kind])
 const row={box,kind,id,title,p,v,key:view.account.id+':'+kind+':'+(p?.uid||v.vid)}
 rows.push(row)
 if(kind==='follow')return
 const input=add(line,'input')
 input.maxLength=kind==='dm'?300:120
 input.placeholder=kind==='dm'?'写给 '+p.name+' 的私信':'在本视频下发表一条公开评论'
 input.setAttribute('aria-label',input.placeholder)
 input.value=$(kind+'Text').value
 input.oninput=()=>{row.custom=true;bindPicture(row)}
 row.input=input
 if(kind==='comment'){
  row.picRow=add(parent,'div',undefined,'picRow')
  row.thumb=add(row.picRow,'img')
  row.thumb.alt='此条评论的配图'
  row.picLabel=add(row.picRow,'span')
  row.switchPic=add(row.picRow,'button')
  row.switchPic.onclick=()=>{row.omit=!row.omit;bindPicture(row)}
  bindPicture(row)
 }
}
function link(parent,type,id,title){
 if(view.demo)return
 const a=add(parent,'a',title)
 a.href='https://www.douyin.com/'+type+'/'+encodeURIComponent(id)
 a.target='_blank';a.rel='noopener noreferrer'
}
function render(){
 const list=$('list');list.replaceChildren();rows=[]
 $('mode').textContent=view?.demo?'离线演示':view?'真实预览':'等待预览'
 $('mode').className='badge'+(view?.demo?' demo':'')
 $('account').textContent=view?.account.name||''
 $('counter').textContent=''
 if(!view?.videos.length){
  const el=add(list,'section',undefined,'empty')
  const art=add(el,'div',undefined,'art')
  for(const glyph of ['message','search','send'])add(art,'div').append(icon(glyph))
  add(el,'h2',view?'没有找到匹配的视频':busy?'正在读取视频与评论':'从关键词开始')
  add(el,'p','填好固定文案后，可选择搜索并直接执行。想单独挑选对象或改写某一条时，先点“仅搜索并预览”。')
  const btn=add(el,'button','看看演示效果');btn.style.marginTop='12px';btn.onclick=()=>$('demo').click()
  return
 }
 const people=new Set(view.videos.flatMap(v=>v.people.map(p=>p.uid)))
 $('counter').textContent='「'+view.query+'」 · '+(view.ai?'AI 确认 ':'评论含 ')+view.terms+'　｜　'+view.videos.length+' 个视频 · 命中 '+people.size+' 人'
 for(const [i,v] of view.videos.entries()){
  const card=add(list,'article'),top=add(card,'div',undefined,'heading')
  const line=add(top,'div',undefined,'flex video')
  add(line,'span','视频 '+String(i+1).padStart(2,'0'),'badge')
  add(line,'small',v.incomplete?'未能加载评论':'已读 '+v.read+' 条 · 命中 '+v.people.length+' 人'+(v.steps?' · 已翻 '+v.steps+' 次':''))
  link(line,'video',v.vid,'查看视频 ↗')
  add(top,'h3',v.title).style.marginTop='10px'
  if(v.aiReason)add(top,'p','AI 视频匹配 · '+v.aiReason)
  if(v.eligible)action(top,'comment',v)
  else add(top,'p','详情页标题相关性不足，已关闭本视频公开评论。')
  for(const p of v.people){
   const part=add(card,'div',undefined,'person'),head=add(part,'div',undefined,'flex')
   add(head,'span',[...p.name][0],'avatar')
   add(head,'strong',p.name);add(head,'span','命中「'+p.word+'」','badge')
   link(head,'user',p.uid,'查看主页 ↗')
   action(add(head,'div',undefined,'right'),'follow',v,p)
   add(part,'blockquote','“'+p.quote+'”')
   if(p.reason)add(part,'p','AI 判断 · '+p.reason+'　原文依据「'+p.evidence+'」')
   action(part,'dm',v,p)
  }
  if(!v.people.length)add(add(card,'div'),'p','当前没有可选用户。可更换评论关键词后重新预览。')
 }
}
$('list').onchange=e=>{
 const row=rows.find(r=>r.box===e.target)
 if(row?.box.checked){
  for(const r of rows)if(row!==r&&row.key===r.key)r.box.checked=false
 }
 setCounts()
}
async function refresh(){
 const seq=++request
 try{
  const state=await api('state')
  if(seq!==request)return
  connected=state.version===2.1
  if(!connected){$('status').textContent='这是旧版服务。请关闭旧版命令窗口，重新双击新版启动脚本。';setCounts();return}
  busy=state.busy
  if(view===undefined||view?.time!==state.scan?.time||view?.partial!==state.scan?.partial){view=state.scan;render()}
  for(const r of rows){
   r.lock=state.history[r.key]
   r.title.textContent=names[r.kind]+(r.lock?' · '+r.lock:'')
   if(r.lock)r.box.checked=false
  }
  $('status').textContent=state.status
  $('status').classList.toggle('warn',/暂停|待核对|限制|提示|失败|已停止/.test(state.status))
  const advice=state.statusAdvice
  $('statusAdvice').hidden=!advice
  $('statusAdvice').textContent=advice?'状态识别 · '+advice.label+' · '+advice.reason+(advice.signals?.length?' · OCR '+advice.signals.join('、'):''):''
  $('logs').replaceChildren()
  for(const l of state.logs)add($('logs'),'div',l)
  setCounts()
 }catch{connected=false;setCounts();$('status').textContent='本地服务未连接，请重新运行启动脚本。';$('preview').disabled=true}
}
async function start(route,body){
 if(busy||loading||!connected)return
 loading=true;setCounts()
 try{return await api(route,body)}
 catch(e){$('status').textContent=e.message;if(!/已停止后续操作/.test(e.message))alert(e.message)}
 finally{loading=false;await refresh()}
}
for(const id of ['demo','login','scan','direct'])$(id).onclick=async()=>{
 const simulate=id==='direct'&&view?.demo
 const b={query:$('query').value.trim(),terms:$('terms').value.trim(),limit:Number($('limit').value),pace:getPace(),options:getOptions(),time:view?.time}
 if(id==='direct'){
  if(b.options.comment&&picture)b.picture=picture.data
  for(const kind of ['comment','dm'])if(b.options[kind]&&!b.options[kind+'Text']&&!(kind==='comment'&&picture)){
   $(kind+'Text').focus()
   return alert('请填写'+(kind==='comment'?'公开评论':'私信内容')+'模板。')
  }
 }
 if((id==='scan'||id==='direct')&&!simulate){
  if(!b.query||!b.terms)return alert('请填写视频和评论关键词。')
  if($('aiEnabled').checked){
   b.ai=requireAI()
   if(!b.ai)return
  }
  const p=b.pace
  if(paceIds.some(k=>p[k]===null||!$(k).checkValidity())||p.videoMin>p.videoMax||p.scrollMin>p.scrollMax){
   $('timing').open=true
   return alert('请检查读取节奏，使用范围内的整数，最小等待时间不能超过最大值。')
  }
 }
 if(!simulate&&id!=='direct'&&rows.some(r=>r.custom||r.box.checked)&&!confirm('切换后会清空当前勾选和逐条修改，固定模板会保留。继续吗？'))return
 await start(simulate?'simulate':id,b)
}
$('reviewKeywords').onclick=async()=>{
 const ai=requireAI()
 if(!ai)return
 $('keywordSuggestion').hidden=true
 keywordSuggestion=await start('keywords',{ai,query:$('query').value,terms:$('terms').value})
 if(!keywordSuggestion)return
 $('keywordReason').textContent=keywordSuggestion.reason
 $('keywordValues').textContent='视频词「'+keywordSuggestion.query+'」 · 评论词「'+keywordSuggestion.terms+'」'
 $('keywordSuggestion').hidden=false
}
$('applyKeywords').onclick=()=>{
 if(!keywordSuggestion)return
 $('query').value=keywordSuggestion.query
 $('terms').value=keywordSuggestion.terms
 $('keywordSuggestion').hidden=true
}
$('inspectStatus').onclick=async()=>{
 const ai=requireAI()
 if(ai)await start('inspect',{ai})
}
$('stop').onclick=()=>api('stop').then(refresh)
$('preview').onclick=async()=>{
 const picks=[]
 for(const r of rows.filter(r=>r.box.checked&&!r.lock)){
  const text=r.input?.value.trim()||''
  const withPicture=r.kind==='comment'&&!!picture&&!r.omit
  if(r.input&&!text&&!withPicture){r.input.focus();return alert('请填写所选项的文案。')}
  picks.push({id:r.id,kind:r.kind,text,withPicture})
 }
 if(!picks.length)return
 const b={picks,picture:picks.some(i=>i.withPicture)?picture.data:undefined,demo:view.demo,time:view.time}
 if(!view.demo&&$('aiEnabled').checked){
  const ai=getAI()
  if(ai.endpoint&&ai.model&&ai.key)b.ai=ai
 }
 await start('run',b)
}
persist()
refresh();setInterval(refresh,1100)

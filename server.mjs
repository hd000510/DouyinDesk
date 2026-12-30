import {demoRoute} from './demo-desk.mjs'
import {LeadDesk} from './lead-desk.mjs'
import {decodePicture} from './picture.mjs'
import http from 'node:http'
import {readFileSync,writeFileSync,existsSync,renameSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'
import path from 'node:path'
import {runtime,loadModules} from './runtime.mjs'
import {home,account,search,compile,directPlan,follow,comment,message} from './actions.mjs'
import {createAssist,splitKeywords} from './ai.mjs'
import {inspectStatus} from './ocr.mjs'
const file=path.join(runtime,'history.json')
const saved=existsSync(file)?JSON.parse(readFileSync(file)):{}
let memory={},mod,scan,busy=false,stopped=false,status='请先体验演示，或打开专用浏览器登录抖音',logs=[],origin
let activePage,statusAdvice,aiTask
const log=s=>{status=s;logs.unshift(new Date().toLocaleTimeString('zh-CN')+'  '+s);logs.length=Math.min(logs.length,80)}
const label={dm:'私信',follow:'关注',comment:'视频评论'}
const history=()=>scan?.demo?memory:saved
function record(key,s){
 history()[key]={s,at:Date.now()}
 if(!scan.demo){
  writeFileSync(file+'.tmp',JSON.stringify(saved))
  renameSync(file+'.tmp',file)
 }
}
function sample(){
 memory={}
 const person=(uid,name,quote,word)=>({id:randomUUID(),uid,name,quote,word})
 return {demo:true,time:Date.now(),account:{id:'demo',name:'体验账号'},query:'手冲咖啡',terms:'温度，研磨',
 videos:[{id:randomUUID(),vid:'10001',title:'浅烘的豆子怎么冲？从水温和注水节奏说起',read:14,eligible:true,
 people:[person('a','山间来信','请问水的温度是多少呀？','温度'),person('b','橘子汽水','研磨要多细，和砂糖差不多吗？','研磨')]},
 {id:randomUUID(),vid:'10002',title:'在家做手冲咖啡，如何减少苦涩感',read:9,eligible:true,
 people:[person('c','木木','我试了降低温度，这次的风味好很多。','温度')]}]}
}
const load=async()=>mod??=await loadModules()
const leadDesk=new LeadDesk(process.env.DESK_TEST
 ?{load:async()=>{throw Error('测试模式不连接真实账号')}}
 :{load,file:path.join(runtime,'single-account-leads.json'),legacyFile:file})
const check=()=>{if(stopped)throw Error('已停止后续操作')}
async function run(list){
 const active=scan.demo?null:await load()
 const page=active?await active.mcp.getPage():null
 if(page)activePage=page
 for(const [i,j] of list.entries()){
  check()
  if(Date.now()-scan.time>1800000)throw Error('预览过期，请重新搜索')
  const title=(j.image?(j.text?'图文评论':'图片评论'):label[j.kind])+' · '+(j.who?.name||j.title).slice(0,36)
  if(active&&j.who&&leadDesk.isExcluded(j.who.uid)){
   log('已跳过排除目标 · '+j.who.name)
   continue
  }
  log((scan.demo?'模拟 ':'')+(i+1)+' / '+list.length+'  '+title)
  if(active){
   const current=await account(active,page)
   if(current.id!==scan.account.id||current.name!==scan.account.name)throw Error('登录账号变化，请重新预览')
  }
  check()
  const mark=(commit=true)=>{check();if(commit)record(j.key,'待核对')}
  let detail
  if(!active){await new Promise(r=>setTimeout(r,450));check();detail='仅演示，未连接抖音'}
  else if(j.kind==='follow')detail=await follow(page,j.who,active.dm,mark)
  else if(j.kind==='dm')detail=await message(page,j.who,j.text,active.dm,mark)
  else detail=await comment(active,page,j,mark)
  record(j.key,active?'已处理':'已模拟')
  log(title+'  '+detail)
  if(active&&i<list.length-1){
   log('当前项已处理，30 秒后执行下一项')
   for(let n=0;n<30;n++){check();await new Promise(r=>setTimeout(r,1000))}
  }
 }
 log(scan.demo?'演示结束，没有真实操作':'已处理所选 '+list.length+' 项，请以抖音页面实际显示为准')
}
function beginAssist(config){
 const task=new AbortController()
 const assist=createAssist(config,{signal:task.signal})
 aiTask=task
 return assist
}
function finish(){busy=false;aiTask=undefined}
async function diagnose(error,assist){
 if(!assist||stopped||!activePage||activePage.isClosed()||
    (!error.pageStatus&&!/登录|验证|平台提示|频繁|限制|账号异常|页面尚未就绪/.test(error.message)))return
 try{statusAdvice=await inspectStatus(activePage,assist)}
 catch(e){if(!stopped)statusAdvice={label:'状态识别未完成',reason:e.message}}
}
async function api(route,b){
 if(route.startsWith('leads/demo/'))return demoRoute(route.slice('leads/demo/'.length),b)
 if(route.startsWith('leads/')){
  if(busy&&route!=='leads/state'&&route!=='leads/stop')throw Error('旧版工作台有任务正在执行')
  return leadDesk.route(route.slice(6),b)
 }
 if((leadDesk.task||leadDesk.watch)&&route!=='state'&&route!=='stop')throw Error('单账号工作台有任务正在处理')
 if(route==='state')return {version:2.1,scan,status,statusAdvice,logs,busy,history:Object.fromEntries(Object.entries(history()).filter(([k])=>k.startsWith(scan?.account.id+':')).map(([k,v])=>[k,v.s]))}
 if(route==='stop'){if(!busy)return {};stopped=true;aiTask?.abort();log('正在停止，已触发的操作仍会核验');return {}}
 if(busy)throw Error('有任务正在执行')
 if(route==='keywords'||route==='inspect'){
  if(route==='inspect'&&(!activePage||activePage.isClosed()))throw Error('请先打开抖音专用浏览器')
  const assist=beginAssist(b.ai)
  busy=true;stopped=false
  try{
   if(route==='keywords')return await assist.keywords(String(b.query??'').trim().slice(0,80),String(b.terms??'').trim().slice(0,150))
   statusAdvice=undefined
   const result=await inspectStatus(activePage,assist)
   check()
   statusAdvice=result
   return result
  }finally{finish()}
 }
 if(route==='direct'&&scan?.demo)throw Error('当前为演示，请先打开抖音登录')
 if(route==='demo'){scan=sample();statusAdvice=undefined;log('演示模式，内容与操作均为模拟');return {}}
 const picture=['simulate','direct','run'].includes(route)?decodePicture(b.picture):null
 if(picture&&(route==='run'?!b.picks?.some(i=>i.kind==='comment'&&i.withPicture===true):!b.options?.comment))throw Error('图片没有对应的公开评论')
 if(route==='simulate'){
  if(!scan?.demo||b.time!==scan.time)throw Error('请重新进入演示')
  const list=directPlan(scan,b.options,memory,picture)
  if(!list.length){log('没有可执行的新操作');return {}}
  busy=true;stopped=false
  run(list).catch(e=>log(e.message)).finally(finish)
  return {}
 }
 if(route==='run'){
  if(!scan||scan.partial||b.time!==scan.time||b.demo!==scan.demo)throw Error('名单已失效或搜索未结束，请重新搜索')
  const list=compile(scan,b.picks,history(),picture)
  if(list.some(j=>j.kind==='comment'&&!scan.videos.find(v=>v.id===j.id)?.eligible))throw Error('视频相关性不足，已停止')
  const assist=!scan.demo&&b.ai?beginAssist(b.ai):null
  statusAdvice=undefined
  busy=true;stopped=false
  run(list).catch(async e=>{log('任务已停止 · '+e.message.slice(0,220));await diagnose(e,assist)}).finally(finish)
  return {}
 }
 busy=true;stopped=false
 let assist
 try{
  statusAdvice=undefined
  scan=null
  if(route==='login'){
   log('正在打开独立浏览器')
   const p=await (await load()).mcp.getPage()
   activePage=p
   await p.goto(home,{waitUntil:'domcontentloaded',timeout:25000})
   await p.bringToFront()
   log('请在专用浏览器中完成登录，再回到工作台搜索')
  }else if(route==='scan'||route==='direct'){
   const q=String(b.query??'').trim(),t=String(b.terms??'').trim()
   if(!q||q.length>80||!splitKeywords(t).length||t.length>150||!Number.isInteger(b.limit)||b.limit<1||b.limit>10)throw Error('请填写视频关键词和评论关键词，视频数为 1 至 10')
   if(b.ai)assist=beginAssist(b.ai)
   const direct=route==='direct'
   if(direct){
    if(!['comment','follow','dm'].some(k=>b.options?.[k]===true))throw Error('请先选择要执行的操作')
    for(const k of ['comment','dm']){
     if(!b.options[k])continue
     const t=b.options[k+'Text']
     if(typeof t!=='string'||(!t.trim()&&!(k==='comment'&&picture))||t.length>(k==='comment'?120:300)||/[\r\n]/.test(t))throw Error('请检查固定文案')
    }
   }
   log('正在核对账号')
   const modules=await load()
   activePage=await modules.mcp.getPage()
   const data=await search(modules,q,t,b.limit,s=>{check();log(s)},b.pace,check,part=>{scan=part},undefined,assist)
   check();scan=data
   if(direct){
    const list=directPlan(scan,b.options,history(),picture)
    if(!list.length){log('没有可执行的新操作，未发送');return {}}
    await run(list)
   }else log(data.videos.length?'预览已生成，勾选后可直接执行':'没有匹配到视频，可更换关键词')
  }else throw Error('操作不存在')
  return {}
 }catch(e){
  log((scan?.partial?'已保留部分结果，未启动发送。':'')+e.message.slice(0,220))
  await diagnose(e,assist)
  throw e
 }
 finally{finish()}
}
const staticRoutes=Object.fromEntries([
 'leads-ui.js','candidates-ui.js','records-ui.js','desk-ui.js','video-links.mjs',
 'leads.css','mark.svg','discover.svg','ui.js','style.css'
].map(asset=>['/'+asset,asset]))
const server=http.createServer(async(req,res)=>{
 const send=(status,body,type='application/json')=>{
  res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; img-src 'self' blob: https://*.douyinpic.com https://*.douyinstatic.com https://*.byteimg.com https://*.pstatp.com; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"})
  res.end(type==='application/json'?JSON.stringify(body):body)
 }
 if('http://'+req.headers.host!==origin)return send(403,{})
 const routes={
  '/':process.env.DESK_TEST?'index.html':'leads.html',
  '/leads':'leads.html','/classic':'index.html',
  ...staticRoutes
 }
 const asset=Object.hasOwn(routes,req.url)?routes[req.url]:null
 if(req.method==='GET'&&asset){
  const type=asset.endsWith('.svg')?'image/svg+xml':asset.endsWith('.html')?'text/html':asset.endsWith('.css')?'text/css':'text/javascript'
  return send(200,readFileSync(new URL(asset,import.meta.url)),type)
 }
 if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json'||req.headers['x-desk']!=='1')return send(403,{})
 try{
  let s='';req.setEncoding('utf8')
  const max=['/direct','/simulate','/run'].includes(req.url)?7300000:150000
  for await(const chunk of req){s+=chunk;if(s.length>max)throw Error('请求过长，图片请控制在 5 MB 以内')}
  send(200,await api(req.url.slice(1),JSON.parse(s)))
 }catch(e){send(400,{error:String(e.message).slice(0,220)})}
})
server.on('error',e=>{if(e.code==='EADDRINUSE')console.error('端口已占用，请查看已打开的工作台。');else console.error(e.message);process.exitCode=1})
server.listen(process.env.DESK_TEST?0:17963,'127.0.0.1',()=>{
 origin='http://127.0.0.1:'+server.address().port
 console.log(origin)
 if(!process.env.DESK_TEST&&!process.env.DESK_NO_OPEN){
  const [command,...args]=process.platform==='win32'?['rundll32.exe','url.dll,FileProtocolHandler']:process.platform==='darwin'?['open']:['xdg-open']
  spawn(command,[...args,origin],{windowsHide:true,stdio:'ignore'}).on('error',()=>console.log('请在浏览器打开 '+origin))
 }
})
process.on('SIGINT',async()=>{stopped=true;leadDesk.stop();await mod?.mcp.closeBrowser().catch(()=>{});process.exit()})

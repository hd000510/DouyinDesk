import {attachPicture,photoComments,verifyPhoto} from './picture.mjs'
import {guard,pace,seconds,rest,videoDetail,videoLinks,moveComments} from './reading.mjs'
import {randomUUID} from 'node:crypto'
import {splitKeywords} from './ai.mjs'
export const home='https://www.douyin.com'
export function idFor(url,type){
 try{
  const x=new URL(url,home)
  const m=x.pathname.match(/^\/(video|user)\/([A-Za-z0-9_-]+)\/?$/)
  if(x.origin===home && m?.[1]===type && (type==='video'?/^\d+$/.test(m[2]):m[2]!=='self'))return m[2]
 }catch{}
 return ''
}
const clean=s=>String(s??'').normalize('NFKC').trim().toLowerCase()
const nick=s=>clean(s).replace(/^@/,'').replace(/\s/g,'')
function commentCandidates(rows,self){
 return rows.flatMap(row=>{
  const uid=idFor(row.userHref,'user')
  if(!uid||row.isAuthor||uid===self.id||!nick(row.username)||nick(row.username)===nick(self.name)||typeof row.commentText!=='string')return []
  return [{uid,name:row.username,quote:row.commentText.slice(0,400),text:row.commentText}]
 })
}
function matchedPeople(candidates,reviews){
 const out=new Map()
 for(const [i,{uid,name,quote}] of candidates.entries()){
  const review=reviews.get(i)
  if(!review||out.has(uid))continue
  out.set(uid,{uid,name,quote,word:review.keyword,reason:review.reason,evidence:review.evidence,id:randomUUID()})
 }
 return [...out.values()]
}
export function matches(rows,keywords,self){
 const keys=splitKeywords(keywords).map(clean),candidates=commentCandidates(rows,self)
 const reviews=new Map()
 for(const [i,row] of candidates.entries()){
  const keyword=keys.find(k=>clean(row.text).includes(k))
  if(keyword)reviews.set(i,{keyword})
 }
 return matchedPeople(candidates,reviews)
}
export function compile(scan,picks,history,picture=null){
 if(!scan||Date.now()-scan.time>1800000) throw Error('预览已失效，请重新搜索')
 if(!Array.isArray(picks)||!picks.length)throw Error('请勾选至少一项')
 const unique=new Set(), actions=[]
 for(const item of picks){
  const {kind,id}=item
  if(!['comment','follow','dm'].includes(kind))throw Error('未知操作')
  const video=scan.videos.find(v=>kind==='comment'?v.id===id:v.people.some(p=>p.id===id))
  if(!video)throw Error('名单已更新，请重新选择')
  const who=kind==='comment'?null:video.people.find(p=>p.id===id)
  const key=[scan.account.id,kind,who?.uid||video.vid].join(':')
  if(unique.has(key)||history[key])throw Error('同一对象有重复或待核对的操作，请只选一次')
  unique.add(key)
  const text=kind==='follow'?'':String(item.text??'').trim()
  if(item.withPicture&&(!picture||kind!=='comment'))throw Error('图片只能随公开评论发送，请重新选择图片')
  const image=item.withPicture===true?picture:null
  if(kind!=='follow'&&((!text&&!image)||text.length>(kind==='dm'?300:120)||/[\r\n]/.test(text)))throw Error('请检查文案，评论限 120 字，私信限 300 字，均为单行')
  actions.push({key,kind,id,text,who,image,author:scan.account.name,accountId:scan.account.id,vid:video.vid,title:video.title,query:scan.query,aiReviewed:!!video.aiReason})
 }
 return actions
}
export async function account({dm},page){
 const a=await dm.readCurrentUser(page,25000)
 if(a.gate)throw Error(a.gate.detail+'，请先完成登录')
 const id=idFor(page.url(),'user')||await page.locator('body').innerText().then(t=>t.match(/抖音号[：:]\s*([a-zA-Z0-9_.-]+)/)?.[1])
 if(!id||!a.username)throw Error('无法确认当前账号，请在独立浏览器中确认登录后重试')
 return {name:a.username,id}
}
export function directPlan(scan,options,history,picture=null){
 const picks=[],seen=new Set()
 if(!options||!['comment','follow','dm'].some(kind=>options[kind]===true))throw Error('请选择操作')
 function include(kind,id,target){
  const key=[scan.account.id,kind,target].join(':')
  if(options[kind]!==true||seen.has(key)||history[key])return
  seen.add(key)
  picks.push({kind,id,withPicture:kind==='comment'&&!!picture,text:kind==='follow'?'':options[kind+'Text']})
 }
 for(const v of scan.videos){
  if(v.eligible)include('comment',v.id,v.vid)
  for(const p of v.people){
   include('follow',p.id,p.uid)
   include('dm',p.id,p.uid)
  }
 }
 return picks.length?compile(scan,picks,history,picture):[]
}
export async function search(mod,query,terms,limit,notify,config={},check=()=>{},partial=()=>{},wait=rest,assist){
 const timing=pace(config)
 const {dm,mcp,relevance}=mod,page=await mcp.getPage()
 const pause=async(kind,step)=>{
  check()
  const sec=seconds(timing,kind)
  notify(step+' · 等待 '+sec+' 秒')
  await wait(sec*1000,check,()=>guard(page))
  check()
  await guard(page)
 }
 const self=await account(mod,page)
 await pause('video','准备搜索')
 notify('正在搜索视频')
 let candidates=await videoLinks(page,query,assist?Math.min(limit*3,30):limit,relevance,{semantic:!!assist})
 if(assist&&candidates.length){
  notify('AI 正在匹配 '+candidates.length+' 个视频标题')
  const named=candidates.map((item,index)=>({id:index+1,title:item.text})).filter(item=>item.title)
  const selected=await assist.videos(named,query,Math.min(named.length,limit*2))
  check()
  candidates=[...selected.keys()].map(id=>candidates[id-1])
 }
 const videos=[]
 const snapshot=()=>({account:self,query,terms,videos:[...videos],time:Date.now(),demo:false,ai:!!assist})
 for(const [index,c] of candidates.entries()){
  if(videos.length>=limit)break
  const vid=idFor(c.url,'video')
  if(!vid||videos.some(v=>v.vid===vid))continue
  const stage='视频 '+(index+1)+' / '+candidates.length
  const ensure=async()=>{
   check()
   await guard(page)
   if(idFor(page.url(),'video')!==vid)throw Error('当前视频已改变，已停止')
  }
  await pause('video',stage+' · 打开视频前')
  const detail=await videoDetail(page,home+'/video/'+vid,query,relevance)
  await ensure()
  const title=detail.title||c.text
  let aiReason
  if(assist){
   notify(stage+' · AI 核对视频详情')
   aiReason=(await assist.videos([{id:1,title,description:detail.description}],query,1)).get(1)
   await ensure()
   if(!aiReason)continue
  }
  let incomplete=false
  notify(stage+' · 读取一级评论')
  await dm.waitForComments(page,8000).catch(()=>{incomplete=true})
  await ensure()
  const collected=new Map()
  const collect=async()=>{
   const rows=await dm.extractTopLevelComments(page,80)
   const size=collected.size
   for(const row of rows){
    if(collected.size>=80)break
    collected.set(JSON.stringify([row.userId||row.userHref,row.commentText]),row)
   }
   return collected.size-size
  }
  await collect()
  let steps=0
  for(let n=1;n<=timing.rounds&&collected.size>0&&collected.size<80;n++){
   await pause('scroll',stage+' · 翻评论 '+n+' / '+timing.rounds)
   await ensure()
   if(!await moveComments(page))break
   steps++
   await wait(2000,check,()=>guard(page))
   await ensure()
   if(!await collect())break
  }
  await ensure()
  let people
  if(assist){
   notify(stage+' · AI 确认评论关键词和采购意向')
   const rows=commentCandidates([...collected.values()],self)
   const reviews=await assist.comments(title,terms,rows)
   await ensure()
   people=matchedPeople(rows,reviews)
  }else people=matches([...collected.values()],terms,self)
  videos.push({id:randomUUID(),vid,title,people,read:collected.size,steps,incomplete:incomplete&&!collected.size,eligible:!!aiReason||detail.score>=0.6,aiReason})
  partial({...snapshot(),partial:true})
  notify(stage+' · 已读 '+collected.size+' 条，命中 '+people.length+' 人')
 }
 return snapshot()
}
async function profile(page,who,dm){
 await page.goto(home+'/user/'+who.uid,{waitUntil:'domcontentloaded',timeout:25000})
 await guard(page)
 const name=page.locator('h1:visible').first()
 await name.waitFor({timeout:8000})
 if(idFor(page.url(),'user')!==who.uid||nick(await name.innerText())!==nick(who.name))throw Error('主页昵称或用户标识不符，已停止')
 await guard(page)
}
export async function follow(page,who,dm,check){
 await profile(page,who,dm)
 const buttons=page.locator('button:visible,[role=button]:visible')
 const done=buttons.filter({hasText:/^\s*(已关注|互相关注|相互关注|已请求|已申请)\s*$/})
 const entry=buttons.filter({hasText:/^\s*[+＋]?\s*关注\s*$/})
 const panel=page.locator('h1:visible').first().locator('xpath=ancestor::*[.//button[normalize-space(.)="私信"]][1]')
 if(await panel.count()!==1)throw Error('主页操作栏不明确，未点击关注')
 if(await panel.locator(done).count()===1)return '已关注或已申请，跳过'
 const button=panel.locator(entry)
 if(await button.count()!==1)throw Error('没有唯一的关注按钮，未操作')
 await guard(page)
 if(idFor(page.url(),'user')!==who.uid)throw Error('主页已改变')
 check()
 await button.click({timeout:4000})
 await panel.locator(done).first().waitFor({timeout:6000})
 await guard(page)
 return '页面显示已关注或已申请'
}
export async function message(page,who,text,dm,check){
 await profile(page,who,dm)
 const panel=page.locator('div[class*="componentsRightPanelwrapper"]:visible')
 const ensure=async()=>{
  const header=panel.locator('.RightPanelHeadertitle:visible')
  if(idFor(page.url(),'user')!==who.uid||await header.count()!==1||nick(await header.innerText())!==nick(who.name))throw Error('私信会话无法核对，停止发送')
  if(await page.locator('[contenteditable=true]:visible').count()!==1||await panel.locator('[contenteditable=true]:visible').count()!==1)throw Error('输入框不唯一，停止发送')
  await guard(page)
 }
 const result=await dm.sendDirectMessage(page,home+'/user/'+who.uid,text,
  {navigationTimeoutMs:25000,actionTimeoutMs:8500,dmOpenRetries:0},
  {expectedUsername:who.name,onStage:async stage=>{
   if(stage.includes('正在发送')||stage.includes('正在触发发送')){
    await ensure()
    if(stage.includes('正在触发发送')&&!await panel.locator('[contenteditable=true]:visible').evaluate(e=>e===document.activeElement))throw Error('输入框焦点已改变')
    check(stage.includes('正在触发发送'))
   }
  }})
 if(result.status!=='sent')throw Error(result.gate?.detail||result.detail||'私信未核实')
 await guard(page)
 return '已在会话中看到消息'
}
export async function comment(mod,page,job,check){
 const detail=await videoDetail(page,home+'/video/'+job.vid,job.query,mod.relevance)
 await guard(page)
 const matchesTitle=job.aiReviewed?!!clean(detail.title)&&clean(detail.title)===clean(job.title):detail.score>=0.6
 if(detail.blocker||!matchesTitle||idFor(page.url(),'video')!==job.vid)throw Error('视频或相关性核验失败')
 const input=page.locator('.comment-input-inner-container [contenteditable=true]:visible,.comment-input-inner-container textarea:visible')
 const placeholder=page.getByText('留下你的精彩评论吧',{exact:true})
 if(await placeholder.count()===1&&await placeholder.isVisible())await placeholder.click({timeout:3000})
 if(await input.count()!==1)throw Error('未找到唯一的视频评论框')
 const list=page.locator('[data-e2e=comment-item],.comment-mainContent,[data-role=top-level-comment]')
 const visible=job.text?list.getByText(job.text,{exact:true}):null
 if(!job.image&&await visible.count())throw Error('页面已有相同评论，未发布')
 const validate=async()=>{
  if(idFor(page.url(),'video')!==job.vid||!(await input.evaluate((el,text)=>(el.value??el.innerText).replace(/\u200B/g,'').trim()===text,job.text).catch(()=>false)))throw Error('视频或输入内容发生变化，未发布')
 }
 await input.focus()
 if(job.text)await input.fill(job.text)
 await guard(page);await validate()
 if(job.image){
  const before=await photoComments(page,job)
  const recheck=await attachPicture(page,job.image,check,validate)
  await input.focus()
  await guard(page);await validate();await recheck()
  check()
  await input.press('Enter',{timeout:3500})
  return verifyPhoto(page,job,before,input)
 }
 check()
 await input.press('Enter',{timeout:3500})
 await visible.first().waitFor({state:'visible',timeout:18000})
 await guard(page)
 return '已在视频评论区看到文案'
}

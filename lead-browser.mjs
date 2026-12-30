import {home,idFor} from './actions.mjs'
import {moveComments,commentViewport,loadedReplies,expandNextReply,videoLinks,pageNotice} from './reading.mjs'

const normalize=value=>String(value??'').normalize('NFKC').trim().replace(/^@/,'').replace(/\s/g,'')
const navigation={waitUntil:'domcontentloaded',timeout:25000}
const textLimit=(text,limit)=>String(text??'').trim().slice(0,limit)
const usersPath='/user/'
const avatarHosts=/(^|\.)(douyinpic\.com|douyinstatic\.com|byteimg\.com|pstatp\.com)$/i
const forbidden=/违反社区规范|消息.{0,8}未发送|消息.{0,8}发送失败|未送达|暂不展示/
const relationText=/互关后才能(?:发送|私信|继续)|互相关注后(?:才可|才能|可以)|仅互关.{0,10}(?:发送|私信)|成为互关好友后/
const privacyText=/对方关闭了?私信|对方的?隐私设置.{0,15}(?:无法|不能)|对方不接收.{0,10}私信|对方设置了?私信权限/

const shareLink=/https?:\/\/[^\s<>"'《》、，。；（）【】,;]+/giu

function normalizeVideoLink(raw){
 let url
 try{url=new URL(raw)}catch{throw Error('链接格式不正确')}
 if(url.username||url.password||url.port||!['www.douyin.com','v.douyin.com','douyin.com'].includes(url.hostname))
  throw Error('不是抖音视频链接')
 if(url.hostname==='v.douyin.com'){
  if(!/^\/[A-Za-z0-9_-]+\/?$/.test(url.pathname))throw Error('抖音短链接不完整')
  return {url:'https://v.douyin.com'+url.pathname.replace(/\/?$/,'/')}
 }
 const post=douyinPost(home+url.pathname+url.search)
 if(!post)throw Error('链接没有指向单条抖音视频或图文')
 const {id,kind}=post
 if(/^\/jingxuan\/?$/.test(url.pathname))return {id,url:home+'/jingxuan?modal_id='+id}
 return {id,url:home+'/'+kind+'/'+id}
}

export function videoInput(value){
 const input=String(value??'').trim()
 const link=input.match(shareLink)?.[0]
 if(!link){
  if(!input||input.length>80||input.includes('://'))throw Error('请输入关键词或抖音视频分享链接')
  return {query:input}
 }
 return {url:normalizeVideoLink(link.replace(/[)\],.;!?]+$/g,'')).url}
}

export function videoLinkQueue(value){
 if(typeof value!=='string')throw Error('请粘贴一条或多条抖音视频链接')
 const bits=value.match(shareLink)||[]
 if(!bits.length)throw Error('没有识别到视频链接，请粘贴抖音复制的完整链接或分享文字')
 const seen=new Set()
 return bits.map((raw,index)=>{
  const link=raw.replace(/[)\],.;!?]+$/g,'')
  try{
   const parsed=normalizeVideoLink(link)
   const key=parsed.id?'video:'+parsed.id:parsed.url
   if(seen.has(key))return {number:index+1,url:parsed.url,status:'duplicate',detail:'同一链接已在队列中'}
   seen.add(key)
   return {number:index+1,url:parsed.url,status:'queued'}
  }catch(error){
   let label
   try{const parsed=new URL(link);label=parsed.hostname+parsed.pathname}catch{label='无法解析的链接'}
   return {number:index+1,label:label.slice(0,140),status:'failed',detail:error.message}
  }
 })
}

export function keywordsFor(input){
 const unique=new Map()
 for(const term of String(input??'').split(/[\s,，、;；]+/u).filter(Boolean)){
  const key=term.normalize('NFKC').toLowerCase()
  if(!unique.has(key))unique.set(key,term)
 }
 return [...unique.values()]
}

export function avatarUrl(value){
 try{
  const url=new URL(value)
  if(url.protocol==='https:'&&avatarHosts.test(url.hostname)&&!url.username&&!url.password&&!url.port)return url.href
 }catch{}
 return ''
}

export async function loadVideoEntries(page,input,limit,relevance,monitor){
 if(input.url)return [{url:input.url,text:''}]
 const list=await videoLinks(page,input.query,Math.min(limit*3,15),relevance,{semantic:true,monitor})
 return list
}

export async function readAccount(page,monitor){
 await page.goto(home+'/user/self',navigation)
 await monitor()
 const heading=page.locator('h1:visible').first()
 await heading.waitFor({timeout:8000})
 await monitor()
 const publicId=await page.locator('body').innerText().then(text=>text.match(/抖音号[：:]\s*([a-zA-Z0-9_.-]+)/)?.[1])
 const id=idFor(page.url(),'user')||(publicId?'douyin:'+publicId:'')
 const name=textLimit(await heading.innerText(),100)
 if(!id||!name)throw Error('无法确认当前抖音账号，请在独立浏览器打开自己的主页')
 return {id,name}
}

function douyinPost(raw){
 try{
  const url=new URL(raw,home)
  if(url.origin!==home||url.username||url.password)return null
  const path=url.pathname.match(/^\/(video|note)\/(\d+)\/?$/)
  if(path)return {id:path[2],kind:path[1]}
  const modal=url.searchParams.get('modal_id')
  const modalPage=/^\/(?:search(?:\/|$)|user(?:\/|$)|jingxuan(?:\/|$)|$)/
  if(modalPage.test(url.pathname)&&/^\d+$/.test(modal||''))return {id:modal,kind:'video'}
 }catch{}
 return null
}

export function currentVideoId(raw){
 return douyinPost(raw)?.id||''
}

async function openCommentsPanel(page,monitor,id){
 const marker=page.locator('[data-e2e="comment-item"],[data-role="top-level-comment"],.comment-mainContent').filter({visible:true})
 const heading=page.getByText(/^全部评论/).filter({visible:true})
 if(await marker.count()||await heading.count())return

 // 精选页 has a first-run player tutorial over the controls.
 const tutorial=page.getByText('我知道了',{exact:true}).filter({visible:true})
 if(await tutorial.count()===1){
  const playerTip=await tutorial.evaluate(el=>{
   for(let depth=0,region=el.parentElement;region&&depth<6&&region!==document.body;depth++,region=region.parentElement){
    const text=region.innerText||''
    if(text.length<220&&text.includes('查看更多推荐视频')&&text.includes('切换视频'))return true
   }
   return false
  })
  if(playerTip){
   await monitor()
   if(currentVideoId(page.url())!==id)throw Error('浏览器已切换到其他视频')
   await tutorial.click({timeout:2500})
   await tutorial.waitFor({state:'hidden',timeout:1800}).catch(()=>{})
  }
 }

 const selector='[data-e2e="feed-comment-icon"],button[data-e2e="comment-icon"],button[data-e2e="comment-button"]'
 const buttons=page.getByRole('button',{name:/^评论(?:\s+\d+)?$/}).or(page.locator(selector)).filter({visible:true})
 const available=await buttons.evaluateAll(elements=>elements.flatMap((el,index)=>{
  const box=el.getBoundingClientRect()
  const hit=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)
  return hit&&el.contains(hit)?[index]:[]
 }))
 if(available.length!==1)return
 await monitor()
 if(currentVideoId(page.url())!==id)throw Error('浏览器已切换到其他视频')
 await buttons.nth(available[0]).click({timeout:3000}).catch(()=>{})
 await monitor()
}

export async function readVideo(page,entry,dm,monitor,{scroll=true,fullComments=false,includeReplies=false,onCount,onReplies,skipVideo}={}){
 await page.goto(entry.url,navigation)
 return readCurrentVideo(page,dm,monitor,{entryText:entry.text,scroll,openComments:true,fullComments,includeReplies,onCount,onReplies,skipVideo})
}

export async function readCurrentVideo(page,dm,monitor,{entryText='',scroll=false,openComments=false,fullComments=false,includeReplies=false,onCount=()=>{},onReplies=()=>{},skipVideo=()=>false}={}){
 await monitor()
 const surface=page.locator('h1:visible,video:visible,[data-e2e="video-desc"]:visible,[data-e2e="feed-comment-icon"]:visible,[data-e2e="comment-list"]:visible').first()
 await surface.waitFor({timeout:8000}).catch(()=>{})
 await monitor()
 const post=douyinPost(page.url())
 if(!post)throw Error('跳转后未打开到可识别的抖音视频或图文')
 const {id,kind}=post
 if(skipVideo(id))return {id,duplicate:true}
 if(openComments)await openCommentsPanel(page,monitor,id)
 const detail=await page.evaluate(()=>{
  const visible=el=>el.getClientRects().length>0
  const title=document.querySelector('h1')
  const description=document.querySelector('[data-e2e="video-desc"]')
  const scopes=document.querySelectorAll('[data-e2e="video-author"],[data-e2e="video-author-name"],[data-e2e="video-info"],[data-e2e="author-info"]')
  const selector='a[href*="/user/"]'
  const links=[...scopes].flatMap(scope=>[scope.closest(selector),...scope.querySelectorAll(selector)].filter(Boolean))
  const link=links.find(el=>visible(el)&&el.innerText?.trim())
  return {title:title?.innerText||document.title,description:description?.innerText,
   author:link?{href:link.href,name:link.innerText.trim(),avatar:link.querySelector('img')?.currentSrc}:null}
 })
 const renderedRows=page.locator('[data-e2e="comment-item"]:visible,[data-role="top-level-comment"]:visible')
 if(!await renderedRows.count())await dm.waitForComments(page,6000).catch(()=>{})
 await monitor()
 const comments=new Map(),replies=new Map()
 const expanded=new Set(),retries=new Map(),waitingReplies=new Map(),perThread=new Map()
 const assertCurrent=()=>{
  if(currentVideoId(page.url())!==id)throw Error('浏览器已切换到其他视频')
 }
 const collect=async()=>{
  assertCurrent()
  const budget=fullComments?Number.MAX_SAFE_INTEGER:60
  const rows=await dm.extractTopLevelComments(page,budget)
  const size=comments.size
  for(const row of rows){
   const uid=idFor(row.userHref,'user')
   const text=textLimit(row.commentText,360)
   if(!uid||!row.username||!text)continue
   comments.set(JSON.stringify([uid,text]),{uid,name:textLimit(row.username,100),text,isAuthor:row.isAuthor})
   if(comments.size>=budget)break
  }
  if(comments.size!==size)onCount(comments.size)
  return comments.size>size
 }
 const collectReplies=async()=>{
  assertCurrent()
  const before=replies.size
  for(const row of await loadedReplies(page)){
   const uid=idFor(row.userHref,'user')
   const text=textLimit(row.text,360)
   const name=textLimit(row.username,100)
   if(!uid||!name||!text)continue
   const parentText=textLimit(row.parentText,360)
   const key=JSON.stringify([uid,text,row.threadKey])
   if(replies.has(key))continue
   replies.set(key,{uid,name,text,parentText,avatar:avatarUrl(row.avatar),role:'楼中楼回复'})
   perThread.set(row.threadKey,(perThread.get(row.threadKey)||0)+1)
  }
  for(const [key,item] of waitingReplies){
   if((perThread.get(item.threadKey)||0)>item.baseline)waitingReplies.delete(key)
  }
  if(replies.size!==before)onReplies(replies.size)
 }
 const readReplies=async()=>{
  if(!includeReplies)return
  await collectReplies()
  if(!fullComments)return
  for(;;){
   assertCurrent()
   let option
   const expandedOne=await expandNextReply(page,expanded,monitor,assertCurrent,value=>{option=value})
   if(expandedOne===null)return
   const baseline=perThread.get(option.threadKey)||0
   waitingReplies.set(option.key,{threadKey:option.threadKey,baseline})
   if(expandedOne){
    for(const period of [400,550,850,1250]){
     await page.waitForTimeout(period)
     await monitor()
     await collectReplies()
     if(!waitingReplies.has(option.key))break
    }
   }
   if(waitingReplies.has(option.key)&&!retries.has(option.key)){
    retries.set(option.key,true)
    expanded.delete(option.key)
    await page.waitForTimeout(450)
   }
  }
 }
 let readState='loaded'
 if(fullComments){
  assertCurrent()
  const initial=await commentViewport(page,'rewind')
  if(initial.moved){await page.waitForTimeout(700);await monitor()}
  await collect()
  await readReplies()
  const position=includeReplies?await commentViewport(page,'check'):initial
  if(position.empty||(position.ended&&position.atBottom))readState='end'
  else if(!position.found||!position.scrollable)readState='no-scroll'
  else{
   readState='no-growth'
   let noGrowth=0
   for(;;){
    await monitor()
    assertCurrent()
    const step=await commentViewport(page,'next')
    if(!step.scrollable){readState='no-scroll';break}
    await page.waitForTimeout(step.moved?750:1250)
    await monitor()
    const added=await collect()
    await readReplies()
    const now=await commentViewport(page,'check')
    if(now.ended||now.empty){
     // A loaded end marker can exist below the viewport before every rendered row has been read.
     if(now.atBottom){readState='end';break}
    }
    if(added||step.moved)noGrowth=0
    else noGrowth++
    if(noGrowth>=3)break
   }
  }
 }else{
  await collect()
  await readReplies()
  for(let turn=0;scroll&&turn<2&&comments.size>0&&comments.size<60;turn++){
   await monitor()
   if(!await moveComments(page))break
   await page.waitForTimeout(1800)
   await monitor()
   if(!await collect())break
  }
 }
 const title=textLimit(detail.title||entryText,180)
 const output=[]
 const authorId=idFor(detail.author?.href,'user')
 if(authorId)output.push({uid:authorId,name:textLimit(detail.author.name,100),avatar:avatarUrl(detail.author.avatar),role:'作者',id,title,text:textLimit(detail.description||title,360)})
 const avatars=await page.evaluate(()=>{
  const links=document.querySelectorAll('[data-e2e*="comment"] a[href*="/user/"],[data-role*="comment"] a[href*="/user/"],.comment-mainContent a[href*="/user/"]')
  return [...links].flatMap(link=>{
   const image=link.querySelector('img')
   return image?.currentSrc&&image.getClientRects().length>0?[[link.href,image.currentSrc]]:[]
  })
 })
 const pic=new Map(avatars.map(([href,url])=>[idFor(href,'user'),avatarUrl(url)]))
 for(const comment of comments.values()){
  output.push({...comment,avatar:pic.get(comment.uid)||'',role:comment.isAuthor?'作者':'评论用户',id,title})
 }
 for(const reply of replies.values())output.push({...reply,id,title})
 return {id,kind,title,output,read:comments.size,readState,replyRead:replies.size,missedReplies:new Set([...waitingReplies.values()].map(item=>item.threadKey)).size}
}

export async function openProfile(page,person,monitor){
 await page.goto(home+usersPath+person.uid,navigation)
 await monitor()
 const heading=page.locator('h1:visible').first()
 await heading.waitFor({timeout:6500})
 await monitor()
 if(idFor(page.url(),'user')!==person.uid)throw Error('目标主页标识不一致')
 const profile=await heading.evaluate(el=>{
  const usable=element=>element?.getClientRects().length>0
  const area=el.closest('[data-e2e="user-info"],[data-e2e="user-profile"],header')
  const signature=[...document.querySelectorAll('[data-e2e="user-signature"],[data-e2e="user-bio"],[class*="signature" i],[class*="userDesc" i]')].find(usable)
  const avatar=[...document.querySelectorAll('[data-e2e="user-avatar"] img,img[data-e2e="user-avatar"],[class*="userAvatar" i] img')].find(usable)||
   [...(area?.querySelectorAll('img')||[])].find(im=>usable(im)&&im.alt?.trim()===el.innerText?.trim())
  return {name:el.innerText.trim(),bio:signature?.innerText?.trim(),avatar:avatar?.currentSrc||avatar?.src}
 })
 if(!profile.name)throw Error('无法确认目标资料')
 return {name:textLimit(profile.name,100),bio:textLimit(profile.bio,300),avatar:avatarUrl(profile.avatar)||person.avatar||''}
}

export function relationState(text){
 const label=String(text??'').trim()
 if(/^(互相关注|相互关注|已互关|朋友)$/.test(label))return 'mutual'
 if(/^(已关注|关注中)$/.test(label))return 'following'
 if(/^(已申请|已请求|请求已发送)$/.test(label))return 'pending'
 if(/^(?:[+＋]\s*)?(关注|回关)$/.test(label))return 'unfollowed'
 return 'unknown'
}

const relationLabels=/^\s*(?:[+＋]\s*)?(关注|回关|已关注|关注中|互相关注|相互关注|已互关|朋友|已申请|已请求|请求已发送)\s*$/

function profileActions(page,messageOnly=false){
 const words=messageOnly?['私信']:['私信','关注','+ 关注','＋ 关注','+关注','＋关注','回关','已关注','关注中','互相关注','相互关注','已互关','已请求','已申请','请求已发送']
 const check=words.map(word=>'normalize-space(.)="'+word+'"').join(' or ')
 return page.locator('h1:visible').first().locator(
  'xpath=ancestor::*[not(self::body or self::html) and .//*[self::button or @role="button"]['+check+']][1]'
 )
}
export async function getRelation(page){
 const region=profileActions(page)
 const controls=region.locator('button:visible,[role=button]:visible').filter({
  hasText:relationLabels
 })
 if(await controls.count()!==1)return {state:'unknown'}
 return {state:relationState(await controls.innerText()),control:controls}
}

export async function waitForRelation(page,monitor){
 for(let i=0;i<8;i++){
  await monitor()
  const result=await getRelation(page)
  if(result.state!=='unknown')return result
  await page.waitForTimeout(400)
 }
 return {state:'unknown'}
}

export async function followLead(page,person,monitor,beforeClick){
 const rel=await waitForRelation(page,monitor)
 if(rel.state==='unknown')throw Error('当前主页未找到唯一的关注状态')
 if(rel.state!=='unfollowed')return rel.state
 await monitor()
 if(idFor(page.url(),'user')!==person.uid||await rel.control.count()!==1||relationState(await rel.control.innerText())!=='unfollowed')
  throw Error('关注前无法确认当前目标')
 beforeClick()
 await rel.control.click({timeout:4500})
 for(let i=0;i<8;i++){
  await monitor()
  const state=(await getRelation(page)).state
  if(['following','pending','mutual'].includes(state))return state
  await page.waitForTimeout(420)
 }
 throw Error('关注结果未确认')
}

function messagePanel(page){
 const bodySelector='div[class*="componentsRightPanelwrapper"]:visible,[data-e2e="im-panel"]:visible'
 const oldHeading='.RightPanelHeadertitle:visible,[data-e2e="im-peer-name"]:visible'
 const currentHeading='.StackLayoutStackChatHeadertitle:visible'
 const legacy=page.locator(bodySelector).filter({has:page.locator(oldHeading)})
 const current=page.locator('[data-e2e="im-dialog"] .StackLayoutpagespageRoot:visible')
  .filter({has:page.locator(currentHeading)}).filter({has:page.locator(bodySelector)})
 const panel=legacy.or(current)
 const heading=panel.locator(oldHeading+','+currentHeading)
 const editor=panel.locator('[contenteditable=true]:visible')
 const notices=panel.locator('[role=alert],[role=status],[data-e2e="im-notice"],[class*="systemNotice" i],.SystemNormalSystemtext')
 const containers=page.locator(bodySelector).or(page.locator('[data-e2e="im-dialog"]:visible'))
 return {panel,heading,editor,notices,containers}
}

export async function inspectLeadConversation(page,person){
 const {panel,heading,editor,containers}=messagePanel(page)
 const panels=await panel.count(),headings=await heading.count(),editors=await editor.count()
 const peer=idFor(page.url(),'user')===person.uid&&panels===1&&headings===1&&
  normalize(await heading.innerText())===normalize(person.name)
 return {peer,panels,headings,editors,hasPanel:panels>0||await containers.count()>0}
}

export async function sendLead(page,person,message,monitor,beforeSend){
 const entry=profileActions(page,true).locator('button:visible,[role=button]:visible').filter({hasText:/^\s*私信\s*$/})
 await entry.first().waitFor({state:'visible',timeout:4500}).catch(()=>{})
 await monitor()
 if(await entry.count()!==1)return {status:'retry_dm',detail:'未核实唯一的私信入口，未提交消息'}
 await monitor()
 if(idFor(page.url(),'user')!==person.uid)throw Error('打开私信前目标主页已改变')
 await entry.click({timeout:4500})
 const {panel,editor,notices}=messagePanel(page)
 const peerOk=async()=>(await inspectLeadConversation(page,person)).peer
 const resultNotice=async()=>{
  const top=await pageNotice(page)
  const local=(await notices.allInnerTexts()).join(' ').slice(0,400)
  if(top?.kind==='relationship'||relationText.test(local))return {status:'waiting_return',detail:'抖音提示互关后才可私信'}
  if(top?.kind==='privacy'||privacyText.test(local))return {status:'unavailable',detail:'对方私信权限不允许接收'}
  if(forbidden.test(local))return {status:'review',detail:'抖音提示消息未发送或未通过核验'}
 }
 const readyBy=Date.now()+12000
 let verified
 do{
  await monitor()
  const detail=await resultNotice()
  if(detail)return detail
  verified=await inspectLeadConversation(page,person)
  if(verified.peer&&verified.editors===1)break
  await page.waitForTimeout(400)
 }while(Date.now()<readyBy)
 if(!verified.peer||verified.editors!==1){
  const reason=!verified.hasPanel?'等待私信面板超时':!verified.peer?'私信面板已出现，未核实到目标会话':'未核实到唯一的私信输入框'
  return {status:'retry_dm',detail:reason+'，未提交消息'}
 }
 const receipt=()=>panel.getByText(message,{exact:true}).evaluateAll(items=>{
  const copies=items.filter(el=>el.getClientRects().length>0&&!el.closest('[contenteditable=true]')&&!el.querySelector('[contenteditable=true]'))
  const failed=copies.some(el=>{
   const bubble=el.closest('[data-e2e*="message-item"],[class*="messageItem" i],[class*="messageBubble" i]')||el.parentElement
   return !!bubble?.querySelector('[title*="发送失败"],[title*="重新发送"],[aria-label*="发送失败"],[aria-label*="重新发送"],[data-status="failed"]')
  })
  return {count:copies.length,failed}
 })
 if((await receipt()).count>0)return {status:'review',detail:'会话已有相同文案，请人工核对'}
 await editor.fill(message)
 await monitor()
 if(!await peerOk()||await editor.count()!==1||!(await editor.evaluate((el,text)=>
    el===document.activeElement&&el.innerText.replace(/\u200B/g,'').trim()===text,message)))
  return {status:'review',detail:'输入后的目标或文案发生变化'}
 beforeSend()
 await editor.press('Enter',{timeout:4500})
 for(let i=0;i<16;i++){
  await monitor()
  const detail=await resultNotice()
  if(detail)return detail
  if(await peerOk()&&(await receipt()).count>0){
   await page.waitForTimeout(700)
   await monitor()
   const notice=await resultNotice()
   if(notice)return notice
   if(!await peerOk())return {status:'review',detail:'回读期间目标会话发生变化'}
   const result=await receipt()
   if(result.failed)return {status:'review',detail:'会话显示消息未发送成功，请人工核对'}
   if(result.count>0)return {status:'sent',detail:'当前会话可见首条私信'}
  }
  await page.waitForTimeout(400)
 }
 return {status:'review',detail:'发送后没有看到可核实的消息，请先检查会话'}
}
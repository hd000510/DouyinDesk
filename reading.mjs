// Only read recognizable platform notices. Content mentioning a notice is not a notice.
export async function pageNotice(page){
 return page.evaluate(()=>{
  const visible=el=>el.getClientRects().length>0 && getComputedStyle(el).visibility!=='hidden' &&
   (!el.checkVisibility||el.checkVisibility({opacityProperty:true,visibilityProperty:true}))
  const content='article,[data-e2e*="comment"],[data-role*="comment"],[class*="comment-content" i],[class*="CommentContent"],.comment-mainContent,.search-result-card,[data-e2e="video-desc"],[data-e2e*="signature"],[class*="signature" i],[contenteditable=true],textarea,[data-e2e="message-content"],[class*="messagebubble" i],a[href*="/video/"]'
  const allowed=el=>visible(el)&&!el.closest(content)
  const challenge='#captcha_container,#captcha-verify-image,[id^="captcha_verify"],[id^="secsdk-captcha"],iframe[src*="captcha" i],iframe[src*="/verify/" i]'
  if([...document.querySelectorAll(challenge)].some(allowed))
   return {kind:'verification',source:'验证控件',text:'页面出现可见的验证控件',hard:true}
  const ignore='h1,h2,h3,[data-e2e*="description"],'+content
  const selectors='[role=alert],[role=alertdialog],[aria-modal=true],dialog[open],[role=dialog],[role=status],[data-e2e*="toast"],[class*="Toast" i],[class*="semi-modal"],[class*="semi-notification"]'
  const gate=/操作(?:过于|太)?频繁|关注(?:过于|太)快|发送(?:过于|太)?频繁|访问(?:过于|太)?频繁|请求(?:过于|太)?频繁|账号(?:异常|受限)|私信功能.{0,12}(?:受限|被封|限制)|功能被封|存在安全风险/
  const verify=/请完成.{0,8}验证|拖动滑块|设备验证|安全验证|请输入.{0,5}验证码|使用原设备扫码/
  const login=/扫码登录|登录后继续|请先登录|登录抖音/
  const relation=/互关后才能(?:发送|私信|继续)|互相关注后(?:才可|才能|可以)|仅互关.{0,10}(?:发送|私信)|成为互关好友后/
  const privacy=/对方关闭了?私信|对方的?隐私设置.{0,15}(?:无法|不能)|对方不接收.{0,10}私信|对方设置了?私信权限/
  const classify=(text,source,hard)=>{
   if(relation.test(text))return {kind:'relationship',source,text,hard:true}
   if(privacy.test(text))return {kind:'privacy',source,text,hard:true}
   if(gate.test(text))return {kind:'restricted',source,text,hard}
   if(verify.test(text))return {kind:'verification',source,text,hard}
   if(login.test(text))return {kind:'login',source,text,hard}
   return null
  }
  let targetNotice=null
  for(const el of document.querySelectorAll(selectors)){
   if(!allowed(el))continue
   const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
   const parts=[]
   while(walker.nextNode()){
    const node=walker.currentNode,parent=node.parentElement
    if(parent&&allowed(parent)&&!parent.closest('script,style,[hidden]')&&node.data.trim())parts.push(node.data.trim())
   }
   const text=parts.join(' ').replace(/\s+/g,' ').trim()
   if(!text||text.length>170)continue
   const type=classify(text,'系统弹窗或提示条',true)
   if(type?.kind==='privacy'||type?.kind==='relationship')targetNotice??=type
   else if(type)return type
  }
  const hasLogin=[...document.querySelectorAll('button,[role=button]')].some(el=>
   allowed(el)&&el.innerText?.trim()==='登录'&&!!el.closest('header,nav,[data-e2e*="top"],[data-e2e*="login"]'))
  if(hasLogin)return {kind:'login',source:'导航登录入口',text:'当前浏览器需要登录抖音',hard:true}
  const block=[...(document.body?.children||[])].filter(el=>allowed(el)&&!el.matches('script,style,iframe,[hidden]'))
  // A dedicated error page can contain a short standalone notice without alert semantics.
  if(block.length===1&&!block[0].matches(ignore)&&!block[0].querySelector(ignore)){
   const text=block[0].innerText?.trim()||''
   if(text.length<=44){
    const type=classify(text,'独立页面提示',false)
    if(type)return type
   }
  }
  return targetNotice
 })
}
export async function readPageSignal(page){
 const notice=await pageNotice(page)
 return notice&&!['relationship','privacy'].includes(notice.kind)?notice.text:null
}
export async function guard(page){
 const signal=await readPageSignal(page)
 if(signal)throw Object.assign(Error(signal+'，已暂停。请在专用窗口核对后再开始'),{pageStatus:true})
}
export const defaults={videoMin:8,videoMax:14,scrollMin:4,scrollMax:8,rounds:2}
export function pace(raw={}){
 const v={...defaults,...raw}
 for(const [key,min,max] of [['videoMin',5,120],['videoMax',5,120],['scrollMin',3,90],['scrollMax',3,90],['rounds',0,5]]){
  if(!Number.isInteger(v[key])||v[key]<min||v[key]>max)throw Error('搜索和打开视频间隔 5–120 秒，翻评论间隔 3–90 秒，翻动 0–5 次，请填整数')
 }
 if(v.videoMin>v.videoMax||v.scrollMin>v.scrollMax)throw Error('最小等待时间不能超过最大值')
 return v
}
export function seconds(p,kind,random=Math.random){
 const lo=p[kind+'Min'],hi=p[kind+'Max']
 return lo+Math.floor(random()*(hi-lo+1))
}
export async function rest(ms,check,monitor){
 for(let n=0;n<ms;n+=250){
  check()
  await new Promise(resolve=>setTimeout(resolve,Math.min(250,ms-n)))
  if(monitor&&(n%1000===750||n+250>=ms))await monitor()
 }
 check()
}
export async function videoDetail(page,url,query,relevance){
 await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000})
 await guard(page)
 await page.locator('h1').first().waitFor({state:'visible',timeout:8000}).catch(()=>{})
 await page.waitForTimeout(1500)
 await guard(page)
 const title=await page.locator('h1').first().innerText({timeout:1000}).catch(()=>page.title())
 const description=await page.locator('[data-e2e="video-desc"]').first().innerText({timeout:500}).catch(()=>'')
 return {title,description,score:relevance.relevanceScore(query,title)}
}
export async function videoLinks(page,query,limit,relevance,{semantic=false,monitor=()=>guard(page)}={}){
 await page.goto('https://www.douyin.com/search/'+encodeURIComponent(query)+'?type=video',{waitUntil:'domcontentloaded',timeout:30000})
 const cards=page.locator('a[href*="/video/"]')
 await cards.first().waitFor({state:'visible',timeout:15000}).catch(()=>{})
 await monitor()
 const current=new URL(page.url())
 if(current.origin!=='https://www.douyin.com'||decodeURIComponent(current.pathname)!=='/search/'+query)throw Error('搜索页与关键词不一致，已停止')
 const box=page.getByPlaceholder('搜索你感兴趣的内容').first()
 if(await box.isVisible()&&(await box.inputValue()).trim()!==query)throw Error('搜索框中的词与本次任务不一致')
 const list=await cards.evaluateAll(anchors=>anchors.filter(a=>a.getClientRects().length).map(a=>({
  url:a.href,text:[a.innerText,a.getAttribute('title'),a.getAttribute('aria-label'),a.querySelector('img')?.alt,a.textContent].map(s=>s?.trim()).find(Boolean)||''
 })))
 const byVideo=new Map()
 for(const item of list){
  const u=new URL(item.url)
  if(u.origin!=='https://www.douyin.com'||!/^\/video\/\d+\/?$/.test(u.pathname)||!item.text||(!semantic&&relevance.relevanceScore(query,item.text)<0.6))continue
  const key=u.pathname.replace(/\/$/,'')
  if(!byVideo.has(key)||(!byVideo.get(key).text&&item.text))byVideo.set(key,item)
  if(byVideo.size>=limit)break
 }
 return [...byVideo.values()]
}
export async function moveComments(page){
 return page.evaluate(()=>{
  const first=document.querySelector('[data-e2e=comment-item],[data-role=top-level-comment],.comment-mainContent')
  if(!first)return false
  let el=first.parentElement
  while(el&&el!==document.body&&!(el.scrollHeight>el.clientHeight+4&&/auto|scroll/.test(getComputedStyle(el).overflowY)))el=el.parentElement
  const scroller=(!el||el===document.body)?document.scrollingElement:el
  if(!scroller||scroller.scrollTop+scroller.clientHeight+2>=scroller.scrollHeight)return false
  scroller.scrollBy({top:Math.max(200,Math.round(scroller.clientHeight*0.7)),behavior:'smooth'})
  return true
 })
}
export function commentViewport(page,direction){
 return page.evaluate(action=>{
  const visible=el=>el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden'
  const rowSelector='[data-e2e="comment-item"],[data-role="top-level-comment"]'
  const lists=[...document.querySelectorAll('.comment-mainContent,[data-e2e="comment-list"],[data-role="comment-list"]')].filter(visible)
  const rows=[...document.querySelectorAll(rowSelector)].filter(visible)
  const seed=lists.find(el=>el.querySelector(rowSelector))||lists[0]||rows[0]
  if(!seed)return {found:false}
  const endPattern=/^(?:暂时没有更多评论|没有更多评论了?|评论已全部加载|全部评论已加载|已显示全部评论|没有更多了)[。！~～]*$/
  const emptyPattern=/^(?:暂无评论|还没有评论|评论已关闭|评论区已关闭)[。！~～]*$/
  const panel=lists.find(el=>el===seed||el.contains(seed))||seed.parentElement
  const statusText=region=>[...region.querySelectorAll('[role=status],[data-e2e*="comment"],span,p,div')].filter(el=>
   el.childElementCount===0&&visible(el)&&!el.closest(rowSelector)).map(el=>(el.innerText||'').trim())
  let area=seed
  for(let depth=0;area&&area!==document.body&&area!==document.documentElement&&depth<8;depth++,area=area.parentElement){
   const overflow=getComputedStyle(area).overflowY
   if(area.clientHeight<100||!['auto','scroll','overlay'].includes(overflow))continue
   const previous=area.scrollTop
   if(action==='rewind'&&previous>1)area.scrollTop=0
   if(action==='next'&&previous+area.clientHeight+2<area.scrollHeight)
    area.scrollTop=previous+Math.floor(area.clientHeight*.76)
   const notes=action==='next'?[]:statusText(area)
   return {
    found:true,scrollable:true,moved:Math.abs(area.scrollTop-previous)>1,
    atBottom:area.scrollTop+area.clientHeight+2>=area.scrollHeight,
    ended:notes.some(note=>endPattern.test(note)),empty:notes.some(note=>emptyPattern.test(note))
   }
  }
  const notes=statusText(panel)
  return {found:true,scrollable:false,moved:false,atBottom:true,ended:notes.some(note=>endPattern.test(note)),empty:notes.some(note=>emptyPattern.test(note))}
 },direction)
}
const replyList='.comment-mainContent,[data-e2e="comment-list"],[data-role="comment-list"]'
const replyItem='[data-role="top-level-comment"],[data-e2e="comment-item"],[data-role="reply"],[data-e2e="comment-reply-item"]'
const replyLayer='.replyContainer,[data-role="comment-replies"],[data-e2e="comment-replies"]'
const expandLabel=/^(?:展开|查看)(?:全部|更多)?\s*\d*\s*(?:条)?(?:更多)?回复$|^(?:展开|查看)更多$/

export function loadedReplies(page){
 return page.evaluate(({list,item,layer})=>{
  const eligible=el=>el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden'
  const own=(row,selector)=>[...row.querySelectorAll(selector)].filter(el=>el.closest(item)===row)
  const read=row=>{
   const people=own(row,'a[href*="/user/"]')
   const name=people.find(person=>person.innerText?.trim())
   const info=own(row,'.comment-item-info-wrap')[0]
   const content=own(row,'[data-role="comment-text"],[data-e2e="comment-text"],[class*="comment-content" i]')[0]||info?.nextElementSibling
   const text=content?.innerText?.trim()
   if(!name||!text)return null
   return {userHref:name.href,username:name.innerText.trim(),text,avatar:people.find(a=>a.href===name.href&&a.querySelector('img'))?.querySelector('img')?.currentSrc}
  }
  const regions=[...document.querySelectorAll(list)].filter(eligible)
  const rows=new Set(regions.flatMap(region=>[...region.querySelectorAll(item)]))
  return [...rows].flatMap(row=>{
   const owner=row.parentElement?.closest(item)
   if(!eligible(row)||(!owner&&!row.closest(layer)&&!row.matches('[data-role="reply"],[data-e2e="comment-reply-item"]')))return []
   const thread=row.closest(layer)?.parentElement?.closest(item)||owner
   const reply=read(row),parent=thread&&read(thread)
   if(!reply)return []
   return [{...reply,parentText:parent?.text||'',threadKey:parent?JSON.stringify([parent.userHref,parent.text]):''}]
  })
 },{list:replyList,item:replyItem,layer:replyLayer})
}

export async function expandNextReply(page,attempted,monitor,assertCurrent,observe=()=>{}){
 const buttons=page.locator('.comment-mainContent .comment-reply-expand-btn,[data-e2e="comment-list"] .comment-reply-expand-btn,.comment-mainContent .replyContainer button,[data-e2e="comment-replies"] button')
  .filter({hasText:expandLabel,visible:true})
 const option=await buttons.evaluateAll((items,seen)=>{
  const rowSelector='[data-e2e="comment-item"],[data-role="top-level-comment"]'
  const tried=new Set(seen)
  for(const [index,button] of items.entries()){
   const row=button.closest(rowSelector)
   const rect=button.getBoundingClientRect()
   const hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)
   if(!row||button.matches(':disabled,[aria-disabled="true"]')||!hit||!button.contains(hit))continue
   const info=[...row.querySelectorAll('.comment-item-info-wrap')].find(el=>el.closest(rowSelector)===row)
   const author=info?.querySelector('a[href*="/user/"]')?.href||row.querySelector('a[href*="/user/"]')?.href||''
   const quote=(row.querySelector('[data-role="comment-text"],[data-e2e="comment-text"],[class*="comment-content" i]')||info?.nextElementSibling)?.innerText?.trim()||''
   const label=button.innerText.trim()
   const position=row.parentElement?.getAttribute('data-index')||''
   const size=row.querySelectorAll('.replyContainer [data-e2e="comment-item"],[data-role="reply"]').length
   const key=JSON.stringify([author,quote,position,label,size])
   if(!tried.has(key))return {index,key,label,threadKey:JSON.stringify([author,quote])}
  }
  return null
 },[...attempted])
 if(!option)return null
 await monitor()
 assertCurrent()
 const next=buttons.nth(option.index)
 if((await next.innerText({timeout:750}).catch(()=>'')).trim()!==option.label)return null
 attempted.add(option.key)
 observe(option)
 try{await next.click({timeout:3000});return true}
 catch{return false}
}
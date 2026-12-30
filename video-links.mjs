const home='https://www.douyin.com'
const hosts=new Set(['douyin.com','www.douyin.com','m.douyin.com','v.douyin.com',
 'iesdouyin.com','www.iesdouyin.com','m.iesdouyin.com'])
const shareStart=/https?:\/\/|(?:snssdk1128|douyin):\/\/|(?<![\w.@%/=-])(?:\/\/)?(?:(?:www|m|v)\.)?(?:ies)?douyin\.com(?=\/|[?#\s]|$)/gi
const endChar=/[\s<>"'“”‘’《》「」『』、。,【】;|(){}\[\]!…\x60]/u
const shortHost='v.douyin.com'

// Normalize the share envelope only. Short URLs are case-sensitive and
// decimal post IDs must never pass through Number.
function cleanShare(value){
 // Keep numbered bullets and keycap emoji separate from the preceding ID.
 return value.replace(/[0-9#*]\uFE0F?\u20E3|[①-⑳⓪⓫-⓴❶-❿]/gu,' ').normalize('NFKC')
  .replace(/[\p{Cf}\uFE00-\uFE0F]/gu,'')
  .replace(/%(?:e2%80%(?:8b|8c|8d|8e|8f)|ef%bb%bf)/gi,'')
  .replace(/\\(?:u002[fF]|\/)|&#(?:47|x2f);/gi,'/')
  .replace(/&(?:amp|#38|#x26);/gi,'&')
  .replace(/&#(?:58|x3a);/gi,':')
  .replace(/%25(?=2f|3a|3f|3d|26)/gi,'%')
  .replace(/%(2f|3a|3f|3d|26|2e)/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16)))
  .replace(/([?&](?:modal_id|aweme_id|item_id)=\d+)\?(?=[a-z_][\w-]*=)/gi,'$1&')
  .replace(/(https?|snssdk1128|douyin)\s*:\s*\/\s*\/\s*/gi,'$1://')
  .replace(/(https?):\/(?!\/)(?=(?:(?:v|www|m)\.)?(?:ies)?douyin\.com\/)/gi,'$1://')
  .replace(/(?:www|m|v)\s*[.。]\s*(?:ies)?douyin\s*[.。]\s*com(?=[\s/?#]|$)/gi,
   host=>host.replace(/\s/g,'').replace(/。/g,'.'))
  .replace(/((?:ies)?douyin\.com)[ \t]*\/[ \t]*(?:\r?\n[ \t]*)?(?=[a-z0-9_-]+(?:\/|[?#]))/gi,'$1/')
  .replace(/(\/(?:share\/)?(?:video|note|slides|aweme\/detail)\/)\s*(?=\d)/gi,'$1')
  .replace(/(v\.douyin\.com\/[a-z0-9_-]{2,})[ \t]*\r?\n[ \t]*([a-z0-9_-]{2,}\/)(?=$|[\s?#,\p{Script=Han}])/giu,'$1$2')
  .replace(/(\/(?:video|note|slides)\/)(\d{5,})[ \t]*\r?\n[ \t]*(\d{3,})(?=[/?#\s]|$)/gi,(raw,prefix,left,right)=>left.length+right.length===19?prefix+left+right:raw)
  .replace(/(douyin\.com\/(?:[a-z0-9_-]+|(?:share\/)?(?:video|note|slides)\/\d+)\/)(?=(?:v\.|www\.|m\.)?(?:ies)?douyin\.com\/)/gi,'$1 ')
}

// A fresh protocol starts the next item even if two share texts are glued
// together. A URL inside the query of an unrelated redirect is not an item.
function shareTokens(value){
 const text=cleanShare(value),tokens=[]
 let start=-1,lastScan=-1,joined=false
 function add(end){
  if(start<0)return
  const chunk=text.slice(start,end)
  const cut=chunk.search(endChar)
  const token=(cut<0?chunk:chunk.slice(0,cut)).replace(/[.。，、~！!？?…*]+$/gu,'')
  if(token)tokens.push(token)
 }
 for(const m of text.matchAll(shareStart)){
  if(start>=0){
   // Ignore URLs buried in tracking parameters, without re-scanning long strings.
   const gap=text.slice(lastScan,m.index)
   joined=endChar.test(gap)?false:joined||/[?&=]/.test(text[m.index-1])
   lastScan=m.index
   if(joined)continue
  }
  if(m[0].startsWith('//')&&/\w:$/.test(text.slice(Math.max(0,m.index-2),m.index)))continue
  add(m.index)
  start=lastScan=m.index
 }
 add(text.length)
 return tokens
}

function address(raw){
 const app=/^(?:douyin|snssdk1128):\/\//i.test(raw)
 if(app){
  const match=raw.match(/^(?:douyin|snssdk1128):\/\/(aweme\/detail|video|note)\/(\d+)\/?(?=$|[?#\p{Script=Han}\p{Extended_Pictographic}])/iu)
  if(!match)throw Error('口令未指向单条作品')
  return home+'/'+(match[1].toLowerCase()==='note'?'note':'video')+'/'+match[2]
 }
 return /^https?:\/\//i.test(raw)?raw:'https://'+raw.replace(/^\/\//,'')
}

function parseWebUrl(raw){
 const href=address(raw)
 if(href.includes('\\')||/^https?:\/\/[^/?#]*@/i.test(href))throw Error('链接地址异常')
 // End native share text at Chinese copy, emoji or a closing decoration.
 // Search URLs may themselves contain Chinese, so only trim after the ID.
 const clean=href
  .replace(/^(https?:\/\/v\.douyin\.com\/[a-z0-9_-]+)\/{1,2}(?:(?:0?[1-9]|1[0-2])\/(?:0?[1-9]|[12]\d|3[01]))(?=$|[^\d]).*$/iu,'$1/')
  .replace(/^(https?:\/\/v\.douyin\.com\/[a-z0-9_-]+)\/{2,}(?=$|[\p{Script=Han}\p{S}])/iu,'$1/')
  .replace(/^(https?:\/\/v\.douyin\.com\/[a-z0-9_-]+\/?)(?:(?:[\p{Script=Han}\p{S}@:*—]|\.+(?=[\p{Script=Han}\p{S}])|%%).*)$/iu,'$1')
  .replace(/(\/(?:video|note|slides)\/\d+\/?|[?&](?:modal_id|aweme_id|item_id)=\d+)(?:(?:[\p{Script=Han}\p{S}@:*—]|\.+(?=[\p{Script=Han}\p{S}])|%%).*)$/iu,'$1')
 let url
 try{url=new URL(clean)}catch{throw Error('链接格式不正确')}
 if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.port||!hosts.has(url.hostname))
  throw Error('不是支持的抖音作品域名')
 return url
}

function postAt(url){
 const path=url.pathname.match(/^\/(?:share\/)?(video|note|slides)\/(\d+)\/?$/i)
 const modalPage=/^\/(?:search(?:\/|$)|user(?:\/|$)|jingxuan(?:\/|$)|discover(?:\/|$)|follow(?:\/|$)|recommend(?:\/|$)|$)/
 const names=path||modalPage.test(url.pathname)?['modal_id']:/^\/(?:share\/)?(?:video|note)\/?$/.test(url.pathname)?['aweme_id','item_id','modal_id']:[]
 const ids=names.flatMap(name=>url.searchParams.getAll(name))
 if(path)ids.push(path[2])
 if(!ids.length||!ids.every(id=>/^\d{1,20}$/.test(id)&&id===ids[0]))return null
 const kind=/^\/(?:share\/)?(?:note|slides)\//i.test(url.pathname+'/')?'note':'video'
 return {id:ids[0],kind}
}

function normalizeVideoLink(raw){
 const url=parseWebUrl(raw)
 if(url.hostname===shortHost){
  if(!/^\/[a-z0-9_-]+\/?$/i.test(url.pathname))throw Error('短链不完整或混入了其他路径')
  return {url:'https://'+shortHost+url.pathname.replace(/\/?$/,'/'),short:true}
 }
 const post=postAt(url)
 if(!post)throw Error('缺少唯一的作品编号，可能是主页、直播或残缺链接')
 const {id,kind}=post
 if(/^\/jingxuan\/?$/.test(url.pathname))return {id,url:home+'/jingxuan?modal_id='+id}
 return {id,url:home+'/'+kind+'/'+id}
}

export function videoInput(value){
 const input=String(value??'').trim()
 if(!shareTokens(input).length){
  if(!input||input.length>80||input.includes('://'))throw Error('请输入关键词或抖音视频分享链接')
  return {query:input}
 }
 const first=videoLinkQueue(input).find(row=>row.status==='queued')
 if(!first)throw Error('未找到有效的抖音作品链接')
 return {url:first.url}
}

export function videoLinkQueue(value){
 if(typeof value!=='string')throw Error('请粘贴一条或多条抖音视频链接')
 const tokens=shareTokens(value)
 if(!tokens.length)throw Error('没有识别到链接，请复制包含抖音网址的分享文案')
 const seen=new Map()
 return tokens.map((token,index)=>{
  const number=index+1
  try{
   const parsed=normalizeVideoLink(token)
   const key=parsed.id?'video:'+parsed.id:parsed.url
   const item={number,url:parsed.url,status:'queued'}
   if(parsed.short)item.short=true
   if(seen.has(key))return {...item,status:'duplicate',detail:'与第 '+seen.get(key)+' 条重复'}
   seen.set(key,number)
   return item
  }catch(error){
   const label=token.split(/[?#]/,1)[0].replace(/\/\/[^/]*@/,'//').slice(0,140)
   return {number,label,status:'failed',detail:error.message}
  }
 })
}

export function douyinPost(raw){
 try{
  const url=new URL(raw,home)
  if(url.origin!==home||url.username||url.password)return null
  return postAt(url)
 }catch{return null}
}

export function currentVideoId(raw){
 return douyinPost(raw)?.id||''
}

// Only convert a known official mobile redirect to its desktop URL.
// Leave ordinary /video/, /note/ and modal pages exactly as the user opened them.
export function desktopRedirect(raw){
 try{
  const url=new URL(raw)
  if(!hosts.has(url.hostname)||url.hostname===shortHost||url.username||url.password||url.port||
    !['http:','https:'].includes(url.protocol))return ''
  if(url.origin===home&&!url.pathname.startsWith('/share/'))return ''
  const post=postAt(url)
  return post?home+'/'+post.kind+'/'+post.id:''
 }catch{return ''}
}

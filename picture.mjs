import {guard} from './reading.mjs'

const maxBytes=5*1024*1024
export function decodePicture(value){
 if(value===undefined||value===null)return null
 if(typeof value!=='string'||value.length>Math.ceil(maxBytes/3)*4+40)throw Error('评论图片过大，最大 5 MB')
 const parts=value.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/)
 if(!parts)throw Error('评论图片仅支持 JPG、PNG、WebP')
 const buffer=Buffer.from(parts[2],'base64')
 const ext=parts[1]
 const header=buffer.toString('hex',0,12)
 const valid=ext==='png'?header.startsWith('89504e470d0a1a0a')&&buffer.toString('ascii',12,16)==='IHDR':
  ext==='jpeg'?header.startsWith('ffd8ff'):header.startsWith('52494646')&&header.endsWith('57454250')
 if(!valid||buffer.length<24||buffer.length>maxBytes||buffer.toString('base64')!==parts[2])throw Error('图片格式不符或文件损坏，请重新选择')
 return {name:'comment.'+(ext==='jpeg'?'jpg':ext),mimeType:'image/'+ext,buffer}
}
export const attachmentSelector='.comment-input-inner-container input[type=file]'
export async function imageControl(page){
 const files=page.locator(attachmentSelector)
 if(await files.count()!==1)return null
 const accept=(await files.getAttribute('accept')||'').toLowerCase()
 return !accept||/image\/|\.(?:jpe?g|png|webp)/.test(accept)?files:null
}
// Only inspect media adjacent to this editor, never a general upload input.
async function stage(page){
 return page.evaluate(()=>{
  const box=document.querySelector('.comment-input-inner-container')
  if(!box)return {media:[],loading:true}
  const scope=box.parentElement?.querySelector('[data-e2e=comment-item],.comment-mainContent')?box:box.parentElement||box
  const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'
  const media=[]
  for(const el of scope.querySelectorAll('img,canvas,div,span')){
   if(!visible(el)||el.closest('[data-e2e=comment-item],a[href*="/user/"]'))continue
   const rect=el.getBoundingClientRect()
   if(Math.min(rect.width,rect.height)<28&&Math.max(rect.width,rect.height)<46)continue
   if(el.tagName==='IMG'&&el.complete&&el.naturalWidth)media.push(el.currentSrc||el.src)
   else if(el.tagName==='CANVAS'&&el.width&&el.height)media.push('canvas:'+el.width+':'+el.height)
   else{
    const bg=getComputedStyle(el).backgroundImage
    if(bg.startsWith('url('))media.push(bg)
   }
  }
  const loading=[...scope.querySelectorAll('[aria-busy=true],[role=progressbar],[class*="uploading" i],[class*="loading" i]')].some(visible)||/上传中|正在上传/.test(scope.innerText)
  const failed=/上传失败|图片过大|图片格式不支持|图片审核未通过|图片加载失败|图片不符合|不支持图片|图片尺寸不符合/.test(scope.innerText)||
   [...document.querySelectorAll('[role=alert],[class*="toast" i]')].some(e=>visible(e)&&/失败|过大|不支持|超出|不符合/.test(e.innerText))
  return {media:[...new Set(media)],loading,failed}
 })
}
export async function attachPicture(page,picture,check,validate,timeout=18000){
 const input=await imageControl(page)
 if(!input||await input.isDisabled())throw Error('该视频未找到可用的图片评论入口，未发布')
 const accepts=(await input.getAttribute('accept')||'').toLowerCase().split(',').map(s=>s.trim()).filter(Boolean)
 const aliases=picture.mimeType==='image/jpeg'?['.jpeg','.jpg','.pjpeg']:['.'+picture.mimeType.split('/')[1]]
 if(accepts.length&&!accepts.some(a=>a==='image/*'||a===picture.mimeType||aliases.includes(a)))throw Error('当前评论框不接受此图片格式，未发布')
 const before=await stage(page)
 if(await input.evaluate(el=>!!el.files?.length))throw Error('评论框已有图片，请先移除原草稿')
 await guard(page);await validate();check(false)
 await input.setInputFiles(picture,{timeout:5000})
 const deadline=Date.now()+timeout
 let readySince=0,previous=''
 do{
  check(false)
  await guard(page)
  const now=await stage(page)
  if(now.failed)throw Error('抖音提示图片未上传成功，未发布')
  const added=now.media.filter(src=>!before.media.includes(src))
  if(!now.loading&&added.length===1){
   if(added[0]!==previous){previous=added[0];readySince=Date.now()}
   if(Date.now()-readySince>=1200){
    return async()=>{
     const final=await stage(page)
     if(final.loading||final.failed||!final.media.includes(previous))throw Error('图片预览发生变化，未发布')
    }
   }
  }else{previous='';readySince=0}
  await page.waitForTimeout(250)
 }while(Date.now()<deadline)
 throw Error('没有确认图片加载完成，已停止，未改发纯文字')
}
export async function photoComments(page,job){
 return page.evaluate(({text,author,accountId})=>{
  const clean=s=>s?.replace(/\s+/g,'').replace(/^@/,'')||''
  const results=[]
  for(const row of document.querySelectorAll('[data-e2e=comment-item],[data-role=top-level-comment]')){
   if(!row.getClientRects().length)continue
   const authorLink=row.querySelector('a[href*="/user/"]')
   const uid=authorLink?.getAttribute('href')?.match(/\/user\/([^/?#]+)/)?.[1]
   const byName=[...row.querySelectorAll('a[href*="/user/"]')].some(a=>clean(a.innerText)===clean(author))
   if(accountId&&uid!==accountId&&!byName)continue
   if(text&&!clean(row.innerText).includes(clean(text)))continue
   for(const img of row.querySelectorAll('img')){
    if(!img.complete||!img.naturalWidth||!img.getClientRects().length||img.closest('a[href*="/user/"],[class*="avatar" i],[class*="emoji" i],[data-role=reply]'))continue
    const box=img.getBoundingClientRect()
    if(Math.max(box.width,box.height)<44)continue
    results.push([uid,row.getAttribute('data-id'),img.currentSrc||img.src].join('|'))
   }
  }
  return results
 },{text:job.text,author:job.author,accountId:job.accountId})
}
export async function verifyPhoto(page,job,before,input,timeout=18000){
 const end=Date.now()+timeout
 do{
  await guard(page)
  const after=await photoComments(page,job)
  const cleared=await input.evaluate(el=>!(el.value??el.innerText).replace(/[\s\u200B]/g,'')).catch(()=>false)
  if(cleared&&after.some(key=>!before.includes(key)))return '已在评论区看到本账号新增的图片评论'
  await page.waitForTimeout(450)
 }while(Date.now()<end)
 throw Error('图片评论已触发提交，未能在页面确认结果。请手动核对，不会自动重发')
}

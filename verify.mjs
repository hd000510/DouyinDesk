import {attachPicture,decodePicture,imageControl,verifyPhoto} from './picture.mjs'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {pathToFileURL} from 'node:url'
import path from 'node:path'
import {loadModules,runtime} from './runtime.mjs'
import {guard,pace,seconds,rest} from './reading.mjs'
import {home,compile,search,matches,follow,comment,message,directPlan} from './actions.mjs'
import {createAssist} from './ai.mjs'
import {inspectStatus} from './ocr.mjs'
const modules=await loadModules()
const {chromium}=await import(pathToFileURL(path.join(runtime,'node_modules/playwright/index.mjs')))
const browser=await chromium.launch({executablePath:process.env.DOUYIN_MCP_CHROME_PATH,headless:true})
const server=spawn(process.execPath,['--no-warnings','server.mjs'],{env:{...process.env,DESK_TEST:'1'},stdio:['ignore','pipe','inherit'],windowsHide:true})
try{
 const [buf]=await once(server.stdout,'data')
 const base=buf.toString().trim()
 const page=await browser.newPage({viewport:{width:1360,height:900}})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.setDefaultTimeout(6000)
 await page.route('**/*',route=>route.request().url().startsWith(base+'/')?route.continue():route.abort())
 await page.goto(base)
 await page.route(base+'/keywords',async route=>{
  const req=route.request().postDataJSON()
  assert.match(req.ai.goal,/主营 GPT API/)
  assert.equal(req.ai.key,'test-key')
  await route.fulfill({json:{query:'GPT API 上游',terms:'找上游，批量接入，渠道采购',reason:'聚焦采购和渠道对接。'}})
 })
 await page.locator('#key').fill('test-key')
 await page.locator('#reviewKeywords').click()
 await page.locator('#applyKeywords').click()
 assert.equal(await page.locator('#query').inputValue(),'GPT API 上游')
 assert.equal(await page.evaluate(()=>JSON.stringify(localStorage).includes('test-key')),false)
 await page.screenshot({path:path.join(runtime,'initial.png')})
 await page.locator('#commentText').fill('谢谢分享！水温和注水节奏的对比很直观。')
 await page.locator('#dmText').fill('你好，想接着聊一下手冲咖啡的细节，方便吗？')
 await page.reload()
 await page.locator('#demo').click()
 await page.locator('article').first().waitFor()
 assert.equal(await page.locator('article').count(),2)
 assert.equal(await page.locator('#list input:checked').count(),0)
 const commentBox=page.locator('.heading .line input:not([type=checkbox])').first()
 const dmBox=page.locator('.person .line input:not([type=checkbox])').first()
 assert.match(await commentBox.inputValue(),/^谢谢分享/)
 assert.match(await dmBox.inputValue(),/^你好/)
 await dmBox.fill('你好，关于手冲的水温，方便接着聊聊吗？')
 await page.locator('#dmText').fill('你好，之前提到的手冲问题，方便交流一下吗？')
 assert.equal(await dmBox.inputValue(),'你好，关于手冲的水温，方便接着聊聊吗？')
 assert.match(await commentBox.inputValue(),/^谢谢分享/)
 for(let i=0;i<3;i++)await page.locator('#list input[type=checkbox]').nth(i).check()
 await page.locator('#query').fill('手冲咖啡')
 await page.locator('#terms').fill('温度，研磨')
 const buffer=await page.locator('.brand svg').screenshot({type:'png'})
 const sample={name:'示例.png',mimeType:'image/png',buffer}
 await page.locator('#photo').setInputFiles(sample)
 await page.locator('#thumb').waitFor()
 assert.equal(await page.locator('.picRow:visible').count(),2)
 assert.equal(await page.locator('.person img').count(),0)
 await page.locator('.picRow button').first().click()
 assert.equal(await page.locator('.picRow img:visible').count(),1)
 await page.locator('#removePhoto').click()
 assert.equal(await page.locator('.picRow:visible').count(),0)
 await page.locator('#photo').setInputFiles(sample)
 await page.locator('#thumb').waitFor()
 await page.screenshot({path:path.join(runtime,'preview.png')})
 await page.locator('#preview').click()
 assert.equal(await page.locator('dialog').count(),0)
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('演示结束'))
 assert.equal(await page.locator('#list input[type=checkbox]:disabled').count(),3)
 await page.setViewportSize({width:390,height:844})
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await page.setViewportSize({width:1360,height:900})
 await page.locator('#demo').evaluate(el=>{window.confirm=()=>true;el.click()})
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('均为模拟'))
 await page.locator('article .right input').first().check()
 await page.locator('article .right input').nth(1).check()
 await page.locator('#preview').click()

 await page.locator('#stop').click()
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('已停止'))
 assert.equal(await page.locator('#list input[type=checkbox]:disabled').count(),0)
 await page.locator('#commentText').fill('')
 await page.locator('#autoFollow').check()
 await page.locator('#autoComment').check()
 await page.locator('#autoDm').check()
 await page.locator('#direct').click()
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('演示结束'),null,{timeout:10000})
 assert.equal(await page.locator('#list input[type=checkbox]:disabled').count(),8)
 assert.match(await page.locator('#logs').textContent(),/图片评论/)
 assert.equal(await page.evaluate(()=>JSON.stringify(localStorage).includes('data:image')),false)
 console.log('OK · 选图和移除，分行排除，图文与纯图片，未写入浏览器存储')
 console.log('OK · 搜索后自动执行模拟，确认弹窗已移除')
 console.log('OK · 中途停止，未执行项未记入历史')
 assert.deepEqual(errors,[]);await page.close()
 console.log('OK · 离线演示，默认不勾选，模板，直接执行，记录与窄屏布局')
 const p=await browser.newPage();p.setDefaultTimeout(5000);p.on('pageerror',e=>console.log(e.message))
 let gate=false,wrong=false,already=false,withFile=false
 const imagePage='<h1>咖啡的冲泡方法</h1><div class="comment-mainContent" id="entries"></div><div><div class="comment-input-inner-container"><textarea></textarea><div class="commentInput-right-ct"><input hidden type="file" accept=".png,.webp,.jpeg,.pjpeg,.bmp,.jpg"></div></div><div id="photos"></div></div>'+ `
 <script>
 const pick=document.querySelector('input'),edit=document.querySelector('textarea')
 pick.onchange=()=>{
  const im=document.createElement('img'); im.src=URL.createObjectURL(pick.files[0]);im.width=60;im.height=60
  document.querySelector('#photos').append(im)
 }
 edit.onkeydown=e=>{
  if(e.key!=='Enter') return
  e.preventDefault()
  const item=document.createElement('div');item.dataset.e2e='comment-item'
  item.innerHTML='<a href="/user/self123">测试账号</a><span></span>'
  item.querySelector('span').textContent=edit.value
  item.append(document.querySelector('#photos img'))
  document.querySelector('#entries').append(item)
  edit.value=''
 }
 </script>`
 const fixture=url=>{
  const u=new URL(url)
  if(gate)return '<div id="captcha_container">安全验证</div>'
  if(u.pathname==='/user/self')return '<h1>测试账号</h1><p>抖音号：self123</p>'
  if(decodeURIComponent(u.pathname)==='/search/GPT API')return '<a href="/video/456">大模型接口经销怎么找货</a><a href="/video/789">免费账号分享</a>'
  if(u.pathname.startsWith('/search/'))return '<input placeholder="搜索你感兴趣的内容" value="咖啡"><a href="/video/123">咖啡的冲泡方法</a>'
  if(u.pathname==='/video/456')return '<h1>大模型接口经销怎么找货</h1><p data-e2e="video-desc">面向渠道的模型接口接入</p><div class="comment-mainContent"><div data-e2e="comment-item"><a href="/user/test123">小白</a><span data-role="comment-text">想给已有客户换个长期供货方</span> 分享 回复</div><div data-e2e="comment-item"><a href="/user/seller">卖家</a><span data-role="comment-text">我是上游，想找代理</span> 分享 回复</div></div>'
  if(u.pathname==='/video/123'&&withFile)return imagePage
  if(u.pathname==='/video/123')return '<h1>咖啡的冲泡方法</h1><h2>全部评论</h2><div class="comment-mainContent"><div data-e2e="comment-item"><a href="/user/test123">小白</a><span data-role="comment-text">温度多少呢</span> 分享 回复</div><div id="list"></div></div><div class="comment-input-inner-container"><textarea onkeydown="if(event.key===&apos;Enter&apos;){event.preventDefault();document.getElementById(&apos;list&apos;).innerText=this.value;this.value=&apos;&apos;}"></textarea></div>'
  if(u.pathname==='/user/test123')return '<div><h1>小白</h1><button onclick="this.innerText=&apos;已关注&apos;">'+(already?'已关注':'关注')+'</button><button onclick="document.getElementById(&apos;chat&apos;).hidden=false">私信</button></div><div id="chat" class="componentsRightPanelwrapper" hidden><div class="RightPanelHeadertitle">'+(wrong?'小黑':'小白')+'</div><div id="sent"></div><div contenteditable="true" style="width:300px;height:60px" onkeydown="if(event.key===&apos;Enter&apos;){event.preventDefault();document.getElementById(&apos;sent&apos;).textContent=this.innerText;this.innerText=&apos;&apos;}"></div></div>'
  return ''
 }
 await p.route('**/*',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html><body>'+fixture(r.request().url())+'</body></html>'}))
 // Use only an intercepted page. Never open the persistent account browser in tests.
 const m={...modules,mcp:{getPage:async()=>p}}
 assert.throws(()=>pace({videoMin:12,videoMax:7}))
 assert.equal(seconds(pace(),'video',()=>0),8)
 assert.equal(seconds(pace(),'scroll',()=>0.99999),8)
 let calls=0
 await assert.rejects(rest(5000,()=>{if(++calls>1)throw Error('停止')}),/停止/)
 const delays=[]
 const preview=await search(m,'咖啡','温度，豆子',1,()=>{},{},()=>{},()=>{},async n=>delays.push(n))
 assert.equal(delays.length,3)
 assert(delays[0]>=8000&&delays[0]<=14000&&delays[1]>=8000&&delays[2]>=4000)
 assert.deepEqual(directPlan(preview,{comment:true,dm:true,follow:true,commentText:'公开模板',dmText:'私信模板'},{}).map(a=>a.text),['公开模板','','私信模板'])
 await p.setContent('<div data-e2e="comment-item">操作频繁，账号受限，存在安全风险</div><div hidden role="alert">安全验证</div>')
 await guard(p)
 await p.setContent('<div role="alert">操作过于频繁</div>')
 await assert.rejects(guard(p),/操作过于频繁/)
 await p.setContent('<div>账号受限</div>')
 await assert.rejects(guard(p),/账号受限/)
 console.log('OK · 读速范围、等待中断、分模板、评论误报、真实提示拦截')
 const v=preview.videos[0]
 assert.equal(v.people.length,1)
 const person=v.people[0]
 assert.equal(person.name,'小白')
 const raw={username:'小白',userHref:home+'/user/test123',commentText:'温度'}
 assert.equal(matches([raw,raw,{...raw,isAuthor:true,userHref:home+'/user/xyz'},{...raw,userHref:'https://other.com/user/x'},{...raw,userHref:home+'/user/self123'}],'温度',preview.account).length,1)
 const picks=[{kind:'comment',id:v.id,text:'咖啡真香'},{kind:'follow',id:person.id},{kind:'dm',id:person.id,text:'你好呀'}]
 const list=compile(preview,picks,{})
 assert.throws(()=>compile(preview,[...picks,picks[1]],{}))
 assert.throws(()=>compile(preview,picks,{[list[0].key]:true}))
 assert.throws(()=>compile({...preview,time:0},picks,{}))
 assert.throws(()=>compile(preview,[{...picks[2],id:'forged'}],{}))
 console.log('OK · 评论筛选，去重，过期与名单校验')
 const config={endpoint:'https://api.deepseek.com/chat/completions',model:'deepseek-flash',key:'test-key'}
 const modelResponse=content=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(content)}}]})
 const ai=createAssist(config,{request:async(url,options)=>{
  assert.equal(url.hostname,'api.deepseek.com')
  const body=JSON.parse(options.body),input=JSON.parse(body.messages[1].content)
  assert.equal(body.thinking.type,'disabled')
  if(input.videos){
   assert.match(input.goal,/主营 GPT API/)
   return modelResponse({matches:[{id:1,reason:'涉及渠道寻找接口货源。'}]})
  }
  if(input.comments){
   assert.equal(input.comments.length,2)
   assert.deepEqual(Object.keys(input.comments[0]),['id','text'])
   return modelResponse({matches:[{id:1,keyword:'找上游',evidence:'换个长期供货方',reason:'已有客户并寻求更换上游。'}]})
  }
  assert(input.ocr.includes('安全验证'))
  assert(!JSON.stringify(input).includes('13800138000'))
  assert.deepEqual(Object.keys(input),['ocr','local','allowed'])
  return modelResponse({status:'verification',reason:'请在专用窗口核对验证提示。'})
 }})
 const semantic=await search(m,'GPT API','找上游',1,()=>{},{rounds:0},()=>{},()=>{},async()=>{},ai)
 assert(semantic.ai)
 assert.equal(semantic.videos.length,1)
 assert.equal(semantic.videos[0].people.length,1)
 assert.equal(semantic.videos[0].people[0].evidence,'换个长期供货方')
 assert.equal(compile(semantic,[{kind:'comment',id:semantic.videos[0].id,text:'测试'}],{})[0].aiReviewed,true)
 const badAI=createAssist(config,{request:async()=>modelResponse({matches:[{id:1,keyword:'找上游',evidence:'评论里并不存在',reason:'伪造证据'}]})})
 await assert.rejects(badAI.comments('模型接口','找上游',[{quote:'想换个供货方'}]),/格式不正确/)
 await p.setContent('<main style="padding:60px;font:42px Microsoft YaHei"><div role="alert">请完成安全验证</div><p>13800138000</p></main>')
 assert.equal((await inspectStatus(p,ai)).label,'需要人工验证')
 console.log('OK · AI 关键词建议、视频语义匹配、评论证据校验和本地中文 OCR')
 let count=0
 const mark=()=>count++
 await comment(m,p,list[0],mark)
 await follow(p,person,m.dm,mark)
 already=true
 await follow(p,person,m.dm,mark)
 assert.equal(count,2)
 await message(p,person,'你好呀',m.dm,mark)
 assert.equal(count,4)
 assert.equal(await p.locator('#sent').textContent(),'你好呀')
 console.log('OK · 模拟视频评论、关注、跳过已关注、私信并回读')
 const data='data:image/png;base64,'+buffer.toString('base64')
 const pic=decodePicture(data)
 assert.throws(()=>decodePicture('data:image/jpeg;base64,'+buffer.toString('base64')))
 assert.throws(()=>decodePicture('data:image/png;base64,AAAA'))
 const mixed=directPlan(preview,{comment:true,dm:true,follow:true,commentText:'',dmText:'消息'}, {},pic)
 assert.deepEqual(mixed.map(it=>!!it.image),[true,false,false])
 assert.throws(()=>compile(preview,[{kind:'dm',id:person.id,text:'私信',withPicture:true}],{},pic))
 assert.throws(()=>compile(preview,[{kind:'comment',id:v.id,text:'图文',withPicture:true}],{}))
 let posted=0
 const beforePost=(commit=true)=>{if(commit)posted++}
 await assert.rejects(comment(m,p,{...mixed[0],text:'图文不能丢图'},beforePost),/图片评论入口/)
 assert.equal(posted,0)
 withFile=true
 for(const text of ['','图文一起发布']){
  const result=await comment(m,p,{...mixed[0],text},beforePost)
  assert.match(result,/图片评论/)
  assert.equal(await p.locator('#entries img').count(),1)
  assert.equal(await p.locator('#entries span').textContent(),text)
 }
 assert.equal(posted,2)
 await p.setContent('<div class="comment-input-inner-container"><textarea></textarea><input type=file accept="image/png"></div>')
 await assert.rejects(attachPicture(p,pic,beforePost,async()=>{},200),/未改发纯文字/)
 await assert.rejects(verifyPhoto(p,mixed[0],[],p.locator('textarea'),200),/不会自动重发/)
 assert.equal(posted,2)
 console.log('OK · 纯图片与图文上传、回读、无上传入口、无预览、无回执、私信无图')
 wrong=true
 await assert.rejects(message(p,person,'你好呀',m.dm,mark),/会话|私信/)
 assert.equal(count,4)
 gate=true
 await assert.rejects(follow(p,person,m.dm,mark),/验证/)
 assert.equal(count,4)
 console.log('OK · 会话不符和验证码，均未点击发送')
}catch(e){console.error(e);process.exitCode=1}finally{server.kill();await Promise.race([browser.close(),new Promise(r=>setTimeout(r,2000))]);process.exit(process.exitCode||0)}

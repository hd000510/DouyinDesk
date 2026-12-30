import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import path from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {runtime,loadModules} from '../runtime.mjs'
import {LeadDesk} from '../lead-desk.mjs'
import {readVideo,readCurrentVideo,inspectLeadConversation,sendLead,followLead,openProfile} from '../lead-browser.mjs'
import {pageNotice} from '../reading.mjs'

let browser,modules,server,base
before(async()=>{
 modules=await loadModules()
 const {chromium}=await import(pathToFileURL(path.join(runtime,'node_modules/playwright/index.mjs')))
 browser=await chromium.launch({executablePath:process.env.DOUYIN_MCP_CHROME_PATH,headless:true})
 server=spawn(process.execPath,['--no-warnings','server.mjs'],{
  cwd:fileURLToPath(new URL('..',import.meta.url)),env:{...process.env,DESK_TEST:'1'},stdio:['ignore','pipe','inherit']
 })
 const [buf]=await once(server.stdout,'data')
 base=buf.toString().trim()
})
after(async()=>{server?.kill();await browser?.close()})

const origin='https://www.douyin.com'
const url=origin+'/video/123'
const person={uid:'foo',name:'北岸'}
const comments='<h1>API 中转站交流</h1><div data-e2e="video-author"><a href="/user/author">仅作者</a></div>'+
 '<div class="comment-mainContent" style="overflow:auto;height:600px">'+
 '<div data-e2e="comment-item"><a href="/user/foo">北岸</a><div data-role="comment-text">我自己的站刚上线自助充值</div>'+
 '<div class="replyContainer"><div data-e2e="comment-item"><a href="/user/customer">用户甲</a><span data-role="comment-text">能给个链接吗</span></div></div></div>'+
 '<div data-e2e="comment-item"><a href="/user/guest">乙</a><div data-role="comment-text">有什么稳定渠道</div>'+
 '<div class="replyContainer"><button onclick="document.getElementById(&apos;response&apos;).hidden=false;this.remove()">展开1条回复</button>'+
 '<div id="response" hidden data-role="reply"><a href="/user/reply">南桥</a><span data-role="comment-text">我们站支持自助充值</span></div></div></div>'+
 '<div data-e2e="comment-item" hidden><a href="/user/hidden">丙</a><span data-role="comment-text">我是站长</span></div>'+
 '<div data-e2e="comment-item"><a href="/user/actor">测试账号</a><span data-role="comment-text">我在运营中转站</span></div>'+
 '<div data-role="top-level-comment"><a href="/user/supplier">丁</a><span data-role="comment-text">我可以提供 API 渠道</span></div>'+
 '<span>没有更多评论了</span></div>'
function profile({name='北岸',peer='foo',draft='',notice='',relation='关注',prior=''}={}){
 return '<section><h1>北岸</h1><p>抖音号：beian</p><button id="follow" onclick="this.innerText=&apos;已关注&apos;">'+relation+'</button>'+
 '<button id="entry" onclick="document.getElementById(&apos;chat&apos;).hidden=false">私信</button></section>'+
 '<div id="chat" data-e2e="im-panel" hidden><div data-e2e="im-peer-name"><a href="/user/'+peer+'">'+name+'</a></div>'+
 '<div data-e2e="im-notice">'+notice+'</div><div id="sent">'+prior+'</div>'+
 '<div contenteditable="true" style="height:35px;width:200px" onkeydown="if(event.key===&apos;Enter&apos;){event.preventDefault();document.getElementById(&apos;sent&apos;).textContent=this.innerText;this.innerText=&apos;&apos;}">'+draft+'</div></div>'
}
async function fakeContext(t){
 const context=await browser.newContext({serviceWorkers:'block',offline:true})
 t.after(()=>context.close())
 const errors=[]
 context.on('page',p=>p.on('pageerror',error=>errors.push(error.message)))
 t.after(()=>assert.deepEqual(errors,[]))
 context.setDefaultTimeout(4500)
 await context.route('**/*',async route=>{
  const request=new URL(route.request().url())
  const {pathname}=request
  if(request.origin===base)return route.continue()
  if(request.origin!==origin)return route.abort()
  if(pathname==='/user/self')return route.fulfill({contentType:'text/html; charset=utf-8',body:'<script>history.replaceState(null,"","/user/actor")</script><h1>测试账号</h1><p>抖音号：abc123</p>'})
  const body=pathname==='/user/actor'?'<h1>测试账号</h1><p>抖音号：abc123</p>':
   pathname==='/video/123'?comments:pathname==='/user/foo'?profile():'<p>未打开作品</p>'
  return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html><body>'+body+'</body></html>'})
 })
 return context
}

test('真实浏览器 DOM 隔离一级评论、楼中楼和隐藏行，展开回复，拒绝跳转到错误作品',async t=>{
 const context=await fakeContext(t)
 const page=await context.newPage()
 const inspect=async()=>assert.equal(await pageNotice(page),null)
 const loaded=await readVideo(page,{url},modules.dm,inspect,{scroll:false,includeReplies:true})
 assert.equal(loaded.read,4)
 assert.equal(loaded.replyRead,1)
 assert.deepEqual(loaded.output.map(row=>row.uid),['foo','guest','actor','supplier','customer'])
 assert.equal(loaded.output.at(-1).parentText,'我自己的站刚上线自助充值')
 const full=await readCurrentVideo(page,modules.dm,inspect,{expectedId:'123',fullComments:true,includeReplies:true})
 assert.equal(full.readState,'end')
 assert.equal(full.replyRead,2)
 assert.equal(full.missedReplies,0)
 assert.equal(full.output.at(-1).uid,'reply')
 assert.equal(full.output.at(-1).parentText,'有什么稳定渠道')
 await assert.rejects(readCurrentVideo(page,modules.dm,inspect,{expectedId:'999'}),/作品与所选视频不一致/)
})

test('登录账号核验与当前视频共用上下文，页面真实点击关注、发送与回读',async t=>{
 const context=await fakeContext(t)
 const page=await context.newPage()
 await page.goto(url)
 const desk=new LeadDesk({load:async()=>({...modules,mcp:{getPage:async()=>page}})})
 desk.browserPage=page
 await desk.route('current',{videoId:'123',commentScope:'loaded'})
 await desk.task.finished
 assert.equal(page.url(),url)
 assert.equal(desk.current().account.id,'actor')
 assert.deepEqual(desk.current().candidates.map(person=>person.uid),['foo','supplier'])
 await desk.route('send',{accountId:'actor',revision:desk.revision,ids:['foo'],message:'你好，{昵称}'})
 await desk.task.finished
 assert.equal(desk.current().queue[0].status,'sent',desk.current().status+' '+desk.current().queue[0].detail)
 assert.equal(page.url(),url)
 const target=desk.browserPage
 assert.equal(await target.locator('#follow').innerText(),'已关注')
 assert.equal(await target.locator('#sent').innerText(),'你好，北岸')
 assert.equal(desk.current().queue.length,1)
})

test('同名不同用户、错误会话、已有草稿、相同历史、隐私与互关限制不提交',async t=>{
 const context=await fakeContext(t)
 const page=await context.newPage()
 const monitor=async()=>{}
 await openProfile(page,person,monitor)
 let commits=0
 const commit=()=>commits++
 const followed=await followLead(page,person,monitor,commit)
 assert.equal(followed,'following')
 await followLead(page,person,monitor,commit)
 assert.equal(commits,1)
 for(const options of [{name:'同名以外'},{peer:'other'}]){
  await page.setContent(profile(options))
  await page.click('#entry')
  assert.equal((await inspectLeadConversation(page,person)).peer,false)
 }
 for(const [options,status] of [
  [{draft:'要保留的内容'},'review'],[{prior:'你好'},'review'],[{notice:'互关后才能发送私信'},'waiting_return'],[{notice:'对方关闭了私信'},'unavailable']
 ]){
  await page.setContent(profile(options))
  const result=await sendLead(page,person,'你好',monitor,commit)
  assert.equal(result.status,status)
  assert.equal(await page.locator('#sent').innerText(),options.prior||'')
  if(options.draft)assert.equal(await page.locator('[contenteditable]').innerText(),options.draft)
 }
 assert.equal(commits,1)
})

async function getDesk(t){
 const context=await fakeContext(t)
 await context.setOffline(false)
 const page=await context.newPage()
 const realActions=[]
 // UI tests are restricted to the demo endpoints. Abort even a local request
 // that could otherwise ask the real backend to launch a signed-in browser.
 await page.route(base+'/leads/**',async route=>{
  const path=new URL(route.request().url()).pathname
  if(path==='/leads/state'||path.startsWith('/leads/demo/'))return route.fallback()
  realActions.push(path)
  return route.abort()
 })
 t.after(()=>assert.deepEqual(realActions,[]))
 await page.goto(base+'/leads')
 await page.locator('#demo:enabled').waitFor()
 return page
}
async function assertFits(page,width,height){
 await page.setViewportSize({width,height})
 const dims=await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth])
 assert(dims[0]<=dims[1],JSON.stringify(dims))
}
test('工作台响应式、设置与草稿；错误链接不会启动读取；密钥不落盘',async t=>{
 const page=await getDesk(t)
 for(const width of [1440,1280,1024,900,810,768,550,390,320])await assertFits(page,width,800)
 await page.fill('#input','https://example.com/video/123')
 await page.click('#start')
 assert.match(await page.innerText('#request-error'),/有效/)
 await page.fill('#input',url+'\n'+url)
 assert.match(await page.innerText('#link-count'),/1 条有效.*1 条重复/)
 await page.fill('#message','测试私信')
 await page.click('#model-settings')
 await page.selectOption('#settings-method','ai')
 await page.fill('#key','example-key-123')
 await page.click('#settings-form [type=submit]')
 assert.equal(await page.inputValue('#method'),'ai')
 assert(!await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]).includes('example-key-123')))
 await page.reload()
 await page.locator('#demo:enabled').waitFor()
 await page.click('#start')
 await page.locator('#settings[open]').waitFor()
 assert.equal(await page.inputValue('#key'),'')
 assert.equal(await page.inputValue('#message'),'测试私信')
})

test('演示全流程，切换筛选保留勾选，排除与恢复，个性化私信，历史隔离',async t=>{
 const page=await getDesk(t)
 await page.fill('#message','真实页面草稿')
 await page.click('#demo')
 await page.waitForSelector('.person')
 assert.equal(await page.locator('.person').count(),6)
 assert.equal(await page.locator('.person input:checked').count(),0)
 for(const width of [1440,1280,1024,900,810,768,550,390,320])await assertFits(page,width,800)
 await assertFits(page,1360,860)
 await page.click('[data-filter=possible]')
 await page.check('#select-all')
 assert.equal(await page.innerText('#count'),'2')
 await page.click('[data-filter=confirmed]')
 await page.getByLabel('勾选 林间云').check()
 assert.equal(await page.innerText('#count'),'3')
 await page.click('#selected-summary')
 assert.equal(await page.locator('.person').count(),3)
 await page.click('[data-filter=all]')
 await page.getByRole('button',{name:'查看 阿川的开发笔记 的评论依据'}).click()
 assert.match(await page.innerText('.evidence-list:visible'),/你们支持自助充值吗/)
 await page.click('.evidence-list:visible button')
 await page.waitForFunction(()=>document.querySelector('#total').textContent==='5')
 await page.click('#undo')
 await page.waitForFunction(()=>document.querySelector('#total').textContent==='6')
 await page.click('#clear-selection')
 await page.getByLabel('勾选 林间云').check()
 await page.getByLabel('勾选 阿川的开发笔记').check()
 await page.fill('#message','你好，{昵称}')
 assert.equal(await page.innerText('#preview-text'),'你好，林间云')
 await page.click('#send')
 await page.waitForSelector('#view-records')
 await page.click('#view-records')
 assert.equal(await page.locator('#queue .record').count(),2)
 const history=await page.innerText('#queue')
 assert.match(history,/你好，林间云/)
 assert.match(history,/等回关/)
 assert.match(history,/已发送/)
 await page.click('[data-view=desk]')
 assert(await page.getByLabel('勾选 林间云').isDisabled())
 assert(await page.isDisabled('#send'))
 await page.click('#exit-demo')
 await page.waitForSelector('#demo:enabled')
 assert.equal(await page.inputValue('#message'),'真实页面草稿')
 assert.equal(await page.locator('#queue .record').count(),0)
})

test('初筛阶段不显示零命中，候选全选跳过其他线索，零候选可搜索原文并手动加入',async t=>{
 const context=await fakeContext(t)
 await context.setOffline(false)
 const page=await context.newPage()
 const video={id:'123',title:'演示作品',read:3,replyRead:0}
 const source={id:'123',role:'一级评论',title:video.title,text:'自建的接口可测试'}
 const lead={name:'候选甲',uid:'a',level:'possible',kind:'邀请试用',evidence:source.text,sources:[source]}
 const extra={...lead,uid:'b',name:'供货乙',level:'clue',kind:'渠道供货'}
 const state={revision:'first',account:{id:'test',name:'临时测试'},task:'读取',phase:'screen',taskId:'1',readProgress:{people:3,matched:1,samples:[{kind:'邀请试用',text:source.text}]},videos:[video],resultVideos:[],linkQueue:[],history:{},queue:[],excluded:[],candidates:[]}
 const actions=[]
 await page.route(base+'/leads/**',async route=>{
  const action=new URL(route.request().url()).pathname.slice('/leads/'.length)
  if(action==='state')return route.fulfill({json:state})
  actions.push(action)
  if(action==='comments')return route.fulfill({json:{page:0,total:1,size:25,rows:[{source,uid:'c',index:0,name:'待核实丙'}]}})
  if(action==='include-comment'){
   const data=route.request().postDataJSON()
   assert.equal(data.id,'c')
   state.candidates.push({...lead,uid:'c',name:'待核实丙',kind:'手动加入'})
   return route.fulfill({json:{added:true}})
  }
  return route.abort()
 })
 await page.goto(base+'/leads')
 await page.waitForSelector('#live-samples p')
 assert.equal(await page.innerText('#total'),'…')
 assert.match(await page.innerText('#read-summary'),/初步命中 1/)
 Object.assign(state,{phase:null,task:null,readProgress:null,analysisReady:true,resultVideos:[video],candidates:[lead,extra],revision:'next'})
 await page.waitForSelector('.person')
 assert.equal(await page.locator('.person').count(),1)
 await page.check('#select-all')
 assert.equal(await page.innerText('#count'),'1')
 await page.click('[data-filter=clue]')
 assert.equal(await page.locator('.person input:checked').count(),0)
 await page.click('#clear-selection')
 Object.assign(state,{candidates:[],revision:'empty',scanned:3})
 await page.reload()
 await page.waitForSelector('#review-comments:visible')
 await page.click('#review-comments')
 await page.waitForSelector('.raw-comment')
 await page.click('.raw-comment button')
 await page.waitForFunction(()=>document.querySelector('#total').textContent==='1')
 await page.keyboard.press('Escape')
 assert.equal(await page.innerText('#count'),'0')
 assert.equal(await page.locator('.person input:checked').count(),0)
 assert.equal(await page.innerText('.match-kind'),'手动加入')
 assert(!actions.includes('send'))
})

test('AI 重筛沿用当前作品，范围可见，继续任务带回原范围和批次',async t=>{
 const context=await fakeContext(t)
 await context.setOffline(false)
 const page=await context.newPage()
 const videos=[{id:'123',title:'作品甲',read:9,replyRead:3},{id:'456',title:'作品乙',read:8,replyRead:2}]
 const person={name:'候选甲',uid:'a',level:'possible',kind:'试用',evidence:'提供试用',sources:[{...videos[1],role:'一级评论',text:'提供试用'}]}
 const state={revision:'r1',account:{id:'test',name:'测试'},videos,resultVideos:videos,analysisVideos:videos,analysisId:'batch1',
  analysisReady:true,linkQueue:[],history:{},queue:[],excluded:[],candidates:[person]}
 const actions=[]
 await page.route(base+'/leads/**',async route=>{
  const action=new URL(route.request().url()).pathname.slice('/leads/'.length)
  if(action==='state')return route.fulfill({json:state})
  if(action!=='retry-analysis')return route.abort()
  const body=route.request().postDataJSON()
  actions.push([body.analysisId,body.videoId,body.ai.model])
  Object.assign(state,{status:'模拟接口中断',outcome:{id:'screen-stop',state:'error',phase:'screen'},
   resumeAI:{scope:'456',done:8,total:10}})
  return route.fulfill({json:{started:true}})
 })
 await page.goto(base+'/leads')
 await page.locator('.person').waitFor()
 await page.click('#model-settings')
 await page.selectOption('#settings-method','ai')
 await page.fill('#endpoint','https://test.invalid/v1')
 await page.fill('#model','test')
 await page.fill('#key','only-in-this-page')
 await page.click('#settings-form [type=submit]')
 await page.selectOption('#video-filter','456')
 await page.click('#source-summary')
 assert.equal(await page.inputValue('#analysis-video'),'456')
 assert.match(await page.innerText('#reanalyze'),/10 条发言/)
 await page.selectOption('#analysis-video','')
 assert.match(await page.innerText('#reanalyze'),/22 条发言/)
 await page.selectOption('#analysis-video','456')
 await page.click('#reanalyze')
 await page.waitForSelector('#retry-analysis')
 assert.deepEqual(actions,[['batch1','456','test']])
 await page.click('#retry-analysis')
 assert.equal(await page.inputValue('#analysis-video'),'456')
 assert.match(await page.innerText('#reanalyze'),/8\/10 批/)
 assert.equal(await page.evaluate(()=>JSON.stringify(localStorage).includes('only-in-this-page')),false)
 await page.setViewportSize({width:360,height:720})
 assert(await page.evaluate(()=>document.getElementById('details').scrollWidth<=document.getElementById('details').clientWidth))
})

test('混合粘贴立即预览，分组查看、整理和撤销；提交的只有有效地址，保留短码大小写',async t=>{
 const context=await fakeContext(t)
 await context.setOffline(false)
 const page=await context.newPage()
 const sent=[]
 const idle={revision:'links-test',account:null,videos:[],resultVideos:[],linkQueue:[],history:{},queue:[],excluded:[],candidates:[]}
 await page.route(base+'/leads/**',async route=>{
  const path=new URL(route.request().url()).pathname
  if(path==='/leads/state')return route.fulfill({json:idle})
  if(path!=='/leads/link-queue')return route.abort()
  sent.push(route.request().postDataJSON().links)
  return route.fulfill({json:{started:true}})
 })
 await page.goto(base+'/leads')
 await page.locator('#start:enabled').waitFor()
 const list=['3.45 @读书 复制打开抖音 https://v.douyin.com/aB5_z1/🎉','视频 https://www.douyin.com/video/123?id=ignored','https://www.douyin.com/search/词?modal_id=123','https://notdouyin.example/video/123?secret=ignored','https://www.iesdouyin.com/share/slides/456/']
 const input=list.join('\n')
 await page.fill('#input',input)
 assert.match(await page.innerText('#link-count'),/3 条有效.*1 条重复.*1 条需核对/)
 await page.click('#link-count')
 assert.equal(await page.locator('#parsed-items li').count(),5)
 await page.click('[data-link-filter=failed]')
 assert.equal(await page.locator('#parsed-items li').count(),1)
 assert(!/secret/.test(await page.innerText('#parsed-items')))
 await page.click('[data-link-filter=duplicate]')
 assert.match(await page.innerText('#parsed-items'),/第 2 条重复/)
 await page.click('[data-link-filter=all]')
 for(const width of [1360,810,390,320]){
  await assertFits(page,width,780)
  assert(await page.evaluate(()=>document.getElementById('link-preview').scrollWidth<=document.getElementById('link-preview').clientWidth))
 }
 const expected=['https://v.douyin.com/aB5_z1/',url,origin+'/note/456'].join('\n')
 await page.click('#clean-links')
 assert.equal(await page.inputValue('#input'),expected)
 await page.click('#undo')
 assert.equal(await page.inputValue('#input'),input)
 await page.click('#start')
 await page.waitForFunction(()=>!document.getElementById('start').disabled)
 assert.deepEqual(sent,[expected])
 await page.fill('#input','(没有网址的分享口令)')
 await page.click('#link-count')
 assert.match(await page.innerText('#link-info'),/口令/)
 assert(await page.isDisabled('#clean-links'))
 await page.keyboard.press('Escape')
 const bulk=Array.from({length:120},(_,i)=>'6.8 打开抖音 https://v.douyin.com/xA_'+i+'/！').join('\n')
 await page.fill('#input',bulk)
 await page.click('#link-count')
 assert.equal(await page.locator('#parsed-items li').count(),40)
 await page.click('#next-link')
 assert.equal(await page.innerText('#link-page'),'2 / 3')
 assert.match(await page.locator('#parsed-items li').first().innerText(),/xA_40/)
})

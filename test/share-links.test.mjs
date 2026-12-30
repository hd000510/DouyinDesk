import test from 'node:test'
import assert from 'node:assert/strict'
import {videoLinkQueue,videoInput,currentVideoId,desktopRedirect} from '../video-links.mjs'
import {readVideo} from '../lead-browser.mjs'

const host='https://www.douyin.com'
const short=code=>'https://v.douyin.com/'+code+'/'
const video=id=>host+'/video/'+id
const note=id=>host+'/note/'+id
const good=value=>videoLinkQueue(value).filter(row=>row.status==='queued').map(row=>row.url)
const code='DemoCode9Xz'
const id='9000000000000000001'

test('原生整段分享文字、口令、昵称、表情、日期、话题不干扰地址',()=>{
 const text=[
  '7.93 复制打开抖音，看看【溪水的作品】首条视频 #生活 #vlog '+short(code)+' 10/11 lQx:/ L@j.uS 复制此链接，打开抖音搜索，直接观看视频！',
  '1.2.3 “https://v.douyin.com/abc-1_Q/” 🎉 x@P . 09/28',
  '【点击链接】https://www.douyin.com/note/'+id+'?share_token=private&previous_page=web_code_link。复制此链接，打开抖音！',
  '第3条 https://www.douyin.com/video/1234567复制打开抖音搜索，直接观看！',
  '抖音 https://v.douyin.com/qxUi_1p/💗🌈 分享人 @某某',
  '复制此链接！v.douyin.com/n6YucoP打开抖音',
  'https://v.douyin.com/PpPl12a/【查看图文】'
 ].join('\n')
 assert.deepEqual(good(text),[short(code),short('abc-1_Q'),note(id),video('1234567'),short('qxUi_1p'),short('n6YucoP'),short('PpPl12a')])
 assert(!JSON.stringify(videoLinkQueue(text)).includes('private'))
})
test('零宽字符、全角、斜杠转义、百分号编码、断行和 HTML 实体',()=>{
 const text=[
  'ｈｔｔｐｓ：／／ｖ．ｄｏｕｙｉｎ．ｃｏｍ／ＡｂＣｄ１２３／',
  'h\u200Btt\u2060ps://v.\uFEFFdouyin.com/AB\u200Dxy\u00ADx/',
  'https%3A%2F%2Fv.douyin.com%2FAbCxy_E%2F',
  'https%253A%252F%252Fv.douyin.com%252Fxy87%252F',
  'https&#58;&#47;&#47;www.douyin.com/search/关键词?type=general&amp;modal_id='+id,
  'https:\\/\\/v.douyin.com\\/Id2sX\\/',
  'https : / / v 。douyin． com / bfe435/',
  'https://v.douyin.com/BiGhS\n4qkLP/',
  'https://www.douyin.com/video/7771222111\n345677788',
  'https://v.douyin.com/\nabc123/',
  'https:/v.douyin.com/wdTCb/'
 ].join('\n')
 assert.deepEqual(good(text),[short('AbCd123'),short('ABxyx'),short('AbCxy_E'),short('xy87'),video(id),short('Id2sX'),short('bfe435'),short('BiGhS4qkLP'),video('7771222111345677788'),short('abc123'),short('wdTCb')])
})
test('紧挨着的多条链接、无协议、大小写、中文与 Markdown 标点',()=>{
 const raw='[作品]('+short('x1')+')'+video(id)+short('iUYl')+'v.douyin.com/ayy_1/；WWW.DOUYIN.COM/note/99, //v.douyin.com/JJk/ | http://V.DOUYIN.COM/jjK/“尾部”'
 assert.deepEqual(good(raw),[short('x1'),video(id),short('iUYl'),short('ayy_1'),note('99'),short('JJk'),short('jjK')])
})
test('手机分享页、图集和公开作品深链只转换为抖音网页链接，保留 19 位编号',()=>{
 const inputs=[
  'https://www.iesdouyin.com/share/video/'+id+'/?foo=bar',
  'https://www.iesdouyin.com/share/slides/123456/?item_ids=2',
  'm.douyin.com/share/note/345/',
  'snssdk1128://aweme/detail/567?refer=feed',
  'douyin://note/678',
  'douyin.com/video?aweme_id=789',
  'https://www.douyin.com/user/u12?modal_id=987',
  'https://www.douyin.com/jingxuan?modal_id=111',
  'https://www.douyin.com/discover?modal_id=222',
  'https://www.douyin.com/?modal_id=333'
 ]
 assert.deepEqual(good(inputs.join(' ')),[video(id),note('123456'),note('345'),video('567'),note('678'),video('789'),video('987'),host+'/jingxuan?modal_id=111',video('222'),video('333')])
 assert.equal(desktopRedirect(inputs[0]),video(id))
 assert.equal(desktopRedirect(inputs[1]),note('123456'))
 assert.equal(desktopRedirect('https://wrong.example/share/video/'+id),'')
 assert.equal(currentVideoId(video(id)),id)
 assert.equal(currentVideoId('https://evil.example/video/123'),'')
})
test('按作品编号和短码去重，保留遇到的第一条，准确列出失败原因',()=>{
 const r=videoLinkQueue([video(id),note(id),host+'/search/key?modal_id='+id,
  'v.douyin.com/mXS/','https://v.douyin.com/mXS?a=1','https://v.douyin.com/MxS/',
  host+'/user/noVideo','https://v.douyin.com/',host+'/video/123?modal_id=999',host+'/video/abc'].join('\n'))
 assert.deepEqual(r.map(x=>x.status),['queued','duplicate','duplicate','queued','duplicate','queued','failed','failed','failed','failed'])
 assert.equal(r[1].detail,'与第 1 条重复')
 assert.equal(r[4].detail,'与第 4 条重复')
 assert.equal(videoInput(host+'/user/user1 '+short('xYz')).url,short('xYz'))
 assert.throws(()=>videoLinkQueue('2.78 复制打开抖音 #学习 02/10 K@abc / 独立口令'))
})
test('仿冒站点、带用户名或端口、外站重定向、变形短链不能加入队列',()=>{
 const raw=[
  'https://www.douyin.com.evil.example/video/123',
  'https://evil.example/?url=https%3A%2F%2Fv.douyin.com%2Funsafe%2F',
  'https://www.douyin.com@evil.example/video/123',
  'https://evil.example@v.douyin.com/fake/',
  'https://v.douyin.com:1234/fake/',
  'https://v.douyin.com/fake/next',
  'https://live.douyin.com/12345',
  'https://www.douyin.com/user/whatsup',
  'https://www.douyin.com/video/123abc',
  'https://www.douyin.com/?modal_id=121&modal_id=456',
  'https://www.douyin.com/video/333?modal_id=444',
  'douyin://user/654321',
  'ftp://v.douyin.com/danger/'
 ]
 assert.deepEqual(good(raw.join(' ')),[])
 assert(videoLinkQueue(raw.join(' ')).every(row=>row.status==='failed'&&!row.url))
})
test('短链跳转至同一作品后不再重读评论，直链重复时不进行导航',async()=>{
 const visits=[]
 const page={
  goto:async href=>visits.push(href),
  url:()=> 'https://www.iesdouyin.com/share/slides/'+id+'/'
 }
 const opts={skipVideo:post=>post===id}
 assert.equal((await readVideo(page,{url:video(id)},{},async()=>{},opts)).duplicate,true)
 assert.equal(visits.length,0)
 assert.equal((await readVideo(page,{url:short('resolved')},{},async()=>{},opts)).duplicate,true)
 assert.deepEqual(visits,[short('resolved')])
})
test('长篇混粘 1000 条有效地址，逐条核对顺序和去重',()=>{
 const lines=[],expected=[]
 for(let i=0;i<1000;i++){
  const key='Mix9_'+i
  const raw='复制打开抖音【作品】#测试 '+short(key)+'？！😊 12/09 a@b '+('分享附文'.repeat(28))
  lines.push(raw)
  expected.push(short(key))
  if(i%5===0)lines.push('v.douyin.com/'+key+'?a=b')
  if(i%10===0)lines.push('https://www.douyin.com/user/person'+i)
 }
 const text=lines.join('\n')
 assert(text.length>150000)
 const items=videoLinkQueue(text)
 assert.equal(items.filter(r=>r.status==='duplicate').length,200)
 assert.equal(items.filter(r=>r.status==='failed').length,100)
 assert.deepEqual(items.filter(r=>r.status==='queued').map(r=>r.url),expected)
})

test('紧贴原生分享后缀、符号或日期时保留原始短码，不把日期拼进地址',()=>{
 for(const suffix of ['①','3️⃣','❺','/07/23',':复制','...复制','\n07/23 12:20','/02/14复制','\nYKF:/ 07/23','）','🔥抖音','|复制','．复制','】','🎵','@用户','【分享】','￥','...','⚡','<a>','、','——','＃','复制','，','₴','~','：','；','？','→','👉','','。','**复制此链接','😀','%%','👇🏻','／复制','）复制']){
  for(const prefix of ['https://v.douyin.com/AbcdE/','https://v.douyin.com/AbcdE'])
   assert.deepEqual(good(prefix+suffix),[short('AbcdE')],prefix+suffix)
 }
})

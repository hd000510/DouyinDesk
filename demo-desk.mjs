import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {LeadDesk} from './lead-desk.mjs'

// The demo only knows these fixtures. It has no browser context, model, timers
// for background delivery or on-disk history, and cannot access the real desk.
const examples=[
 {id:'10001',title:'大模型 API 中转站，怎么选计费方式？',comments:[
  ['a','林间云','我自己运营的中转站已经改成按量计费了，后台可以查明细。'],
  ['b','阿川的开发笔记','我们站刚上线自助充值，支持按模型设置倍率。','你们支持自助充值吗？'],
  ['c','木槿','求推荐一个稳定的中转站。'],
  ['d','小满实验室','我这边可以提供 API 渠道，也可以先试用。'],
  ['e','南风','我用的那家服务还不错。'],
  ['me','演示账号','我的站刚上线。']
 ]},
 {id:'10002',title:'New API 接入与渠道维护记录',comments:[
  ['f','舟行','我是站长，最近在给自己的中转站换上游。'],
  ['a','林间云','我们站一直用分组管理不同客户的额度。','客户多了怎么管理？'],
  ['g','青桐','提供模型接口，支持按量计费。'],
  ['h','半糖','这套搭建教程还有后续吗？'],
  ['i','橙子','哪里有好用的 API？'],
  ['j','小鹿','我家小站这个月刚上线，欢迎来试用。']
 ]}
]
const links=examples.map(post=>'https://www.douyin.com/video/'+post.id).join('\n')
function sampleDesk(){
 const page={isClosed:()=>false}
 const followed=new Set(['b'])
 let current
 const desk=new LeadDesk({
  load:async()=>({mcp:{getPage:async()=>page}}),
  inspect:async()=>null,
  delay:async(_,check)=>{await wait(220);check()},
  browser:{
   readAccount:async()=>({id:'me',name:'演示账号'}),
   readVideo:async(_,entry,dm,monitor,options)=>{
    const {id,title,comments}=examples.find(item=>entry.url.endsWith('/'+item.id))
    let read=0,replyRead=0
    const output=[]
    for(const [uid,name,text,parentText] of comments){
     await wait(90)
     await monitor()
     output.push({uid,name,text,parentText,id,title,role:parentText?'楼中楼回复':'一级评论'})
     if(parentText)options.onReplies(++replyRead)
     else options.onCount(++read)
    }
    return {id,title,read,replyRead,output,kind:'video',readState:'end'}
   },
   openProfile:async(_,person)=>{
    current=person.uid
    await wait(170)
    return {name:person.name}
   },
   getRelation:async()=>({state:followed.has(current)?'following':'unfollowed'}),
   followLead:async(_,person,monitor,commit)=>{
    await monitor()
    commit()
    await wait(260)
    followed.add(person.uid)
    return 'following'
   },
   sendLead:async(_,person,message,monitor,commit)=>{
    await monitor()
    if(current==='b')return {status:'waiting_return',detail:'模拟对方仅接受互关好友私信'}
    if(current==='g')return {status:'unavailable',detail:'模拟对方已关闭私信'}
    commit()
    await wait(380)
    return {status:'sent',detail:'模拟发送成功，未联系真实账号'}
   }
  }
 })
 return desk
}

const sessions=new Map()
export async function demoRoute(action,body){
 if(action==='start'){
  const id=randomUUID()
  const desk=sampleDesk()
  if(sessions.size>=10){
   const [oldest,entry]=sessions.entries().next().value
   entry.stop()
   sessions.delete(oldest)
  }
  sessions.set(id,desk)
  await desk.route('link-queue',{links})
  return {id,titles:examples.map(item=>item.title)}
 }
 const desk=sessions.get(body.demoId)
 if(!desk)throw Error('演示已结束，请退出后重新体验')
 if(action==='exit'){
  desk.stop()
  sessions.delete(body.demoId)
  return {}
 }
 if(action==='link-queue')return desk.route(action,{links})
 if(!['state','stop','send','exclude','restore-target','return','retry-analysis','resume-links'].includes(action))throw Error('演示中不可执行此操作')
 return desk.route(action,{...body,ai:undefined,watch:false})
}

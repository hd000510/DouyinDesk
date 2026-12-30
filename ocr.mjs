import path from 'node:path'
import {access} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {runtime} from './runtime.mjs'
import {readPageSignal} from './reading.mjs'

const runtimeRequire=createRequire(path.join(runtime,'package.json'))
const clues=/请先登录|立即登录|登录后继续|扫码登录|请登录|登录|安全验证|请完成验证|设备验证|短信验证码|验证码|验证组件|拖动滑块|操作(?:过于|太)?频繁|发送(?:过于|太)?频繁|请求(?:过于|太)?频繁|访问(?:过于|太)?频繁|账号异常|账号受限|私信功能受限|风险提示|网络异常|页面尚未就绪|加载失败|加载中|内容暂不可见|服务异常|出现错误|请稍后再试|刷新重试|没有找到相关结果|暂时无法(?:评论|私信|关注)|限制(?:关注|评论|私信)/g

export function statusClues(text){
 return [...new Set(text.normalize('NFKC').replace(/[^\S\r\n]+/g,'').match(clues)||[])].slice(0,20)
}

async function recognizeText(image){
 const {createWorker}=runtimeRequire('tesseract.js')
 const languageDir=path.dirname(runtimeRequire.resolve('@tesseract.js-data/chi_sim'))
 const langPath=path.join(languageDir,'4.0.0_best_int')
 await access(path.join(langPath,'chi_sim.traineddata.gz'))
 const worker=await createWorker('chi_sim',1,{langPath,cacheMethod:'none'})
 try{return (await worker.recognize(image)).data.text}
 finally{await worker.terminate()}
}

export async function screenshotText(image){
 const worker=new Worker(new URL(import.meta.url),{workerData:{image}})
 let timer
 try{
  return await new Promise((resolve,reject)=>{
   worker.once('message',resolve)
   worker.once('error',reject)
   worker.once('exit',()=>reject(Error('本地 OCR 进程提前退出')))
   timer=setTimeout(()=>reject(Error('本地 OCR 超时')),20000)
  })
 }finally{
  clearTimeout(timer)
  await worker.terminate()
 }
}

if(!isMainThread&&workerData?.image)parentPort.postMessage(await recognizeText(Buffer.from(workerData.image)))

export async function inspectStatus(page,assist){
 if(!await page.evaluate(()=>location.protocol==='https:'&&
    (location.hostname==='douyin.com'||location.hostname.endsWith('.douyin.com')))){
  throw Error('请先在专用浏览器打开抖音页面')
 }
 const local=await readPageSignal(page).catch(()=>null)
 let signals=[]
 try{
  const image=await page.screenshot({type:'png',scale:'css',timeout:6000})
  signals=statusClues(await screenshotText(image))
 }catch{
  return {label:'本地 OCR 失败',reason:local||'请在专用浏览器人工核对。'}
 }
 if(!signals.length&&!local)return {label:'状态未确认',reason:'截图中未识别到明确的界面提示，请人工核对。'}
 const result=await assist.status(signals,local)
 return {...result,signals}
}

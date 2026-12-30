import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {stripTypeScriptTypes} from 'node:module'
import {execFileSync} from 'node:child_process'
import {pathToFileURL,fileURLToPath} from 'node:url'

const here=path.dirname(fileURLToPath(import.meta.url))
const original=path.resolve(here,'../../work')
const work=fs.existsSync(path.join(original,'Douyin-Engagement-MCP-main/src/browser.ts'))?original:path.join(here,'.local')
export const runtime=path.join(work,'runtime')
fs.mkdirSync(runtime,{recursive:true})
const deps=[
 ['CamarilloG/douyin-keyword-comment-dm-gui','b940fe71c97f11b58d6ef7f269373f006298cd18',{
 'lib/core.mjs':'CFB707E8860D3EC43457DD305C8BFA6C9135F44EABC603D5F398B2C4DF112288',
 'lib/douyin-page.mjs':'646ECE13FFA56CC7628CA71A1D06D5727380D320404641446E1642A435AE10EB'}],
 ['77rickliu/Douyin-Engagement-MCP','18f718c82d9669c9d3197f719b308e8e9c78ed89',{
 'src/browser.ts':'30CF67A18B5E8D6B3D1248D758E8D5372043CE598239C3B3679953226E52B349',
 'src/storage.ts':'C93AAEE3CCFFD543D4AAF0D91FB6B3B91C560BB9FCF2A51162D112E2289DE556',
 'src/relevance.ts':'F0E5B017D5A7B0FCA5AB8E9F02AC41C7A1B7D0913BEB4769F34642DA1A3FE9F9'}]
]
function ensurePackages(){
 const lock=path.join(here,'package-lock.json'),installed=path.join(runtime,'package-lock.json')
 const required=['playwright/index.mjs','tesseract.js/package.json','@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz']
 if(fs.existsSync(installed)&&fs.readFileSync(installed).equals(fs.readFileSync(lock))&&
    required.every(f=>fs.existsSync(path.join(runtime,'node_modules',f))))return
 fs.copyFileSync(path.join(here,'package.json'),path.join(runtime,'package.json'))
 fs.copyFileSync(lock,installed)
 const options={cwd:runtime,stdio:'inherit',windowsHide:true}
 const args=['ci','--ignore-scripts','--no-audit','--no-fund']
 if(process.platform==='win32')execFileSync('cmd.exe',['/d','/c','npm.cmd '+args.join(' ')],options)
 else execFileSync('npm',args,options)
}

export async function loadModules(){
 for(const [repo,commit,files] of deps){
  for(const [name,hash] of Object.entries(files)){
   const source=path.join(work,repo.split('/')[1]+'-main',name)
   if(!fs.existsSync(source)){
    const res=await fetch('https://raw.githubusercontent.com/'+repo+'/'+commit+'/'+name,{signal:AbortSignal.timeout(25000)})
    if(!res.ok) throw Error('获取依赖失败 '+repo+' '+res.status)
    fs.mkdirSync(path.dirname(source),{recursive:true})
    fs.writeFileSync(source,Buffer.from(await res.arrayBuffer()))
   }
   const buf=fs.readFileSync(source)
   if(createHash('sha256').update(buf).digest('hex').toUpperCase()!==hash) throw Error('上游文件版本不符 '+name)
   let built=buf
  if(name.endsWith('.ts')){
   let source=buf.toString()
   if(name==='src/browser.ts'){
    // The pinned source uses constructor parameter properties. Express those
    // fields explicitly so both Node 24 and Node 26 can strip the types.
    source=source.replace(/public readonly (blocker|beforeScreenshot|afterScreenshot)/g,'$1')
     .replace('    this.name = "VerificationRequiredError";',
      '    this.name = "VerificationRequiredError"; this.blocker = blocker; this.beforeScreenshot = beforeScreenshot; this.afterScreenshot = afterScreenshot;')
   }
   built=stripTypeScriptTypes(source,{mode:'strip'})
  }
   fs.writeFileSync(path.join(runtime,path.basename(name).replace(/\.ts$/,'.js')),built)
  }
 }
 ensurePackages()
 fs.writeFileSync(path.join(runtime,'package.json'),JSON.stringify({...JSON.parse(fs.readFileSync(path.join(runtime,'package.json'))),type:'module'}))
 const use=name=>import(pathToFileURL(path.join(runtime,name)).href)
 if(!process.env.CHROME_PATH&&process.platform!=='win32'){
  const paths=['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge','/usr/bin/google-chrome','/usr/bin/chromium']
  const installed=paths.find(file=>fs.existsSync(file))
  if(installed)process.env.CHROME_PATH=installed
 }
 const dm=await use('douyin-page.mjs')
 process.env.DOUYIN_MCP_CHROME_PATH=dm.discoverBrowserExecutable()
 process.env.DOUYIN_MCP_RUNTIME_DIR=path.join(runtime,'local')
 process.env.DOUYIN_MCP_ARTIFACT_DIR=path.join(runtime,'local','images')
 return {dm,mcp:await use('browser.js'),relevance:await use('relevance.js')}
}

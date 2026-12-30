import {rank} from './local-rules.mjs'
export {rank,signalFor,localOperators} from './local-rules.mjs'

// A source belongs to the author of the comment. Never attach a parent comment,
// a post description or a video title as that person's own words.
const compact=text=>String(text||'').normalize('NFKC').toLowerCase().replace(/\s/g,'')
const nick=text=>compact(text).replace(/^@/,'')
export function isSelf(person,account){
 if(!account)return false
 if(typeof account==='string')return person.uid===account
 return person.uid===account.id||person.uid===account.uid||
  (!!account.publicId&&account.publicId===person.publicId)||
  (account.id?.startsWith('douyin:')&&!!account.name&&nick(person.name)===nick(account.name))
}

export function mergePeople(videos,self){
 const people=new Map(),seen=new Set()
 for(const video of videos)for(const row of video.output){
  if(!row.uid||!row.name||!row.text?.trim()||isSelf(row,self)||row.role==='作者'||row.role==='作品介绍')continue
  const {uid,name,role,text,parentText}=row
  const id=video.id||row.id,title=video.title||row.title
  const key=JSON.stringify([uid,id,role,text,parentText])
  if(seen.has(key))continue
  seen.add(key)
  if(!people.has(uid))people.set(uid,{uid,name,avatar:'',bio:'',sources:[]})
  const person=people.get(uid)
  person.avatar ||= row.avatar||''
  person.sources.push({id,title,role,text,parentText,...(video.kind==='note'?{kind:'note'}:{})})
 }
 return [...people.values()]
}

// Reattach matches to the exact original source instead of trusting generated
// identifiers, names or quoted parent text from a model.
export function evidenceMatches(people,matches){
 const originals=new Map(people.map(p=>[p.uid,p]))
 const valid=new Map()
 for(const item of matches){
  const person=originals.get(item.uid)
  if(!person||!['confirmed','possible'].includes(item.level)||!item.evidence?.trim()||!item.reason?.trim())continue
  const sourceIndex=Number.isInteger(item.sourceIndex)&&person.sources[item.sourceIndex]?.text.includes(item.evidence)
   ?item.sourceIndex:person.sources.findIndex(s=>s.text.includes(item.evidence))
  if(sourceIndex<0||valid.get(item.uid)?.level==='confirmed')continue
  valid.set(person.uid,{...person,level:item.level,evidence:item.evidence,reason:item.reason,sourceIndex})
 }
 return rank([...valid.values()])
}

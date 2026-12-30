export const $=id=>document.getElementById(id)
export const all=selector=>[...document.querySelectorAll(selector)]
export function el(tag,className='',text){
 const node=document.createElement(tag)
 node.className=className
 if(text!=null)node.textContent=text
 return node
}

const symbols={
 scan:'M3 8V5q0-2 2-2h3m8 0h3q2 0 2 2v3m0 8v3q0 2-2 2h-3m-8 0H5q-2 0-2-2v-3M3 12h18',
 clock:'M3 12a9 9 0 1 0 9-9 9 9 0 0 0-8 5M3 3v5h5m4-1v5l3 2',
 userX:'M14 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M8 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8m9 6 5 5m0-5-5 5',
 settings:'M10 3 9 5l-2 1-2-.2-2 3.4L4.5 11v2L3 14.8l2 3.4L7 18l2 1 1 2h4l1-2 2-1 2 .2 2-3.4-1.5-1.8v-2L21 9.2l-2-3.4-2 .2-2-1-1-2zM12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 1 0 0-6.8',
 music:'M14 3v12a5 5 0 1 1-5-5m5-7a7 7 0 0 0 7 7',
 down:'m6 9 6 6 6-6',right:'m9 6 6 6-6 6',x:'M6 6l12 12M6 18 18 6',
 external:'M14 3h7v7m0-7L10 14m0-10H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11q3 0 3-3v-4',
 shield:'m12 2 8 3v6q0 7-8 11-8-4-8-11V5zM8 12l3 3 5-6',
 play:'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M10 8l6 4-6 4z',
 alert:'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M12 7v6m0 4v-.15',
 video:'M6 4h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3ZM10 9l5 3-5 3z',
 link:'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
 monitor:'M5 3h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM12 17v4M8 21h8',
 clipboard:'M9 5H6q-2 0-2 2v12q0 2 2 2h12q2 0 2-2V7q0-2-2-2h-3M9 3h6v4H9zm-1 9h8m-8 4h5',
 refresh:'M3 10a9 9 0 0 1 15-5l3 3m0-6v6h-6m6 6a9 9 0 0 1-15 5l-3-3m0 6v-6h6',
 message:'M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-8l-6 4v-5a3 3 0 0 1-1-2V7a3 3 0 0 1 3-3ZM8 9h8m-8 4h5',
 plus:'M5 12h14M12 5v14',
 filter:'M3 5h18l-7 8v5l-4 2v-7Z',
 search:'M10.5 3a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15M16 16l5 5',
 loader:'M21 12a9 9 0 1 1-9-9',
 send:'M21 3 3 10.5l7.5 3L14 21zM10.5 13.5 21 3',
 check:'m5 12 4 4L19 6',
 done:'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M7.5 12l3 3 6-6',
 exit:'M11 4H5q-2 0-2 2v12q0 2 2 2h6m-1-8h11m-5-5 5 5-5 5',
 pause:'M8 6v12m8-12v12'
}
export function icon(name){
 const node=el('i',name==='loader'?'spin':'')
 drawIcon(node,name)
 return node
}
export function drawIcon(node,name){
 const ns='http://www.w3.org/2000/svg'
 const svg=document.createElementNS(ns,'svg')
 svg.setAttribute('viewBox','0 0 24 24')
 const path=document.createElementNS(ns,'path')
 path.setAttribute('d',symbols[name])
 svg.append(path)
 node.setAttribute('aria-hidden','true')
 node.dataset.icon=name
 node.replaceChildren(svg)
}
for(const node of all('[data-icon]'))drawIcon(node,node.dataset.icon)
export function button(label,action,style='text-btn',symbol){
 const node=el('button',style,label)
 node.type='button'
 if(symbol)node.prepend(icon(symbol))
 node.onclick=action
 return node
}
export function avatar(person){
 const hash=Array.from(person.uid||'').reduce((n,ch)=>(n*31+ch.codePointAt(0))%6,0)
 const node=el('span','avatar tone-'+hash,Array.from(person.name)[0])
 node.setAttribute('aria-hidden','true')
 if(person.avatar){
  const img=el('img')
  img.alt=''
  img.referrerPolicy='no-referrer'
  img.loading='lazy'
  img.onerror=()=>img.remove()
  img.src=person.avatar
  node.append(img)
 }
 return node
}
export function external(url,label){
 const node=el('a','text-btn',label)
 node.href=url
 node.target='_blank'
 node.rel='noopener noreferrer'
 node.append(icon('external'))
 return node
}
export function profile(person){
 return external('https://www.douyin.com/user/'+encodeURIComponent(person.uid),'抖音主页')
}
export function highlight(text,needle){
 const node=el('p','quote')
 const start=needle?text.indexOf(needle):-1
 if(start<0||needle===text)node.textContent=text
 else node.append(text.slice(0,start),el('mark','',needle),text.slice(start+needle.length))
 return node
}
export function checkbox(label,checked,change){
 const input=el('input')
 input.type='checkbox'
 input.setAttribute('aria-label',label)
 input.checked=checked
 input.onchange=()=>change(input.checked)
 return input
}
export function timestamp(time){
 return new Date(time).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
}
export function toast(text,undo){
 clearTimeout(toast.timer)
 $('toast').hidden=false
 $('toast').querySelector('span').textContent=text
 $('undo').hidden=!undo
 $('undo').onclick=()=>{$('toast').hidden=true;undo?.()}
 toast.timer=setTimeout(()=>$('toast').hidden=true,undo?5500:2800)
}
export function promptAction(title,text,label,jobs,handler,watch=false){
 $('confirm-title').textContent=title
 $('confirm-text').textContent=text
 $('confirm-list').replaceChildren(...jobs.map(job=>{
  const row=el('div','confirm-row')
  row.append(el('b','',job.person.name),el('p','',job.message))
  return row
 }))
 $('auto-check').hidden=!watch
 $('watch').checked=false
 $('confirm-action').textContent=label
 $('confirm-action').onclick=()=>{
  $('confirm').close()
  handler($('watch').checked)
 }
 $('confirm').showModal()
}
for(const close of all('[data-close]'))close.onclick=()=>close.closest('dialog').close()
export const statuses={sent:'已发送',following:'已关注',review:'待核对',retry_dm:'未提交',unavailable:'无法私信',waiting_return:'等回关',waiting_follow:'等通过',follow_attempt:'关注中',send_attempt:'发送中'}
export const waiting=state=>['waiting_return','waiting_follow'].includes(state)
export function recordBadge(status){
 return el('span','badge '+(status==='sent'?'confirmed':status==='review'?'review':waiting(status)?'possible':'muted'),statuses[status]||status)
}

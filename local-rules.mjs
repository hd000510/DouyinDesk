const compact=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/\s/g,'')

// A topic is context, not an identity signal. Each expression below needs
// first-person evidence or an explicit invitation from the commenter.
const field=/中转站|中转api|api中转|模型中转|new-?api|one-?api|大模型接口|(?:gpt|claude|gemini|ai|模型|openai|codex|deepseek).{0,8}(?:api|接口|中转|渠道|额度|上游|站长)|(?:api|模型)(?:分发|聚合|转发|代理|上游|站|渠道|计费)|令牌额度/
const unrelated=/快递|物流|垃圾中转|废品|回收站|铁路|地铁|车站|货运|驿站|机场接送|公交|转运仓|包裹|火车|高铁|加油站|wordpress|博客|独立站|资源站|导航站|外包|搬运站/
const deny=[
 /(?:你|他|她|大家|建议|不如|可以去|还不如|最好|推荐你|让你|让他|让她|别人|就能)(?:们)?(?:也|还|去|能|都|要|可以|直接|不如|不妨){0,3}(?:自己|自建|自营)(?:搭|做|建|开|用|搞|的|号池|中转)/,
 /(?:一直|平时|自己|我在|刚|比较常|长期)用的|用了.{0,4}(?:天|月|年)|用着.{0,3}还行|我用(?:过|了|的|着|来)|公司给的用不完|(?:想要|需要).{0,4}会自己|会自己(?:开|搭|建)|卖(?:号|账号)|拼车|走我链接|推荐码|邀请链接|充了.{0,6}(?:块|元|刀)/,
 /(?:我的?|目前|现在|一直|平时|之前|自己|我这有个|有个).{0,4}(?:在用的|一直用|用着|刚买|一直在用|用了一|用了半|充过|买的)|亲测|体验过|我用过|我买过/,
 /(?:想|准备|打算|计划|有谁|能不能|有没有人|教我).{0,8}(?:做|搭|建|开).{0,6}(?:中转|号池|站)|我想试|想试试|给我来|给我发|能发我|发我一|我也要|有人能|蹲一|蹲个/,
 /(?:中转|站点?).{0,8}(?:监测|测评|评测|排行|排行榜|汇总|导航)(?:网站|站|平台|工具)|(?:榜单|我们站内).{0,12}(?:监测|测评|统计)|(?:代搭|代建|搭建教程|出售源码|出租设备)/,
 /(?:不是|不做|没有|没开|不再|从没|并非|想当|想做|打算|准备|计划|如何|怎么|想学|想开|想自己|求教).{0,7}(?:站长|开站|搭站|建站|做站|中转站|运营|自建|搭建)/,
 /(?:站点?|接口).{0,5}(?:关停|倒闭|不做了)|我只是(?:用户|代理|客户)|(?:朋友|别人|他|她)(?:自己)?的站/,
 /(?:我(?:们|自己)?|本人)(?:一直|现在|刚|也)?(?:在用|用的|买的|充值|充了|买了|试了|用过|推荐|找到|收藏)|(?:用|试|买)了.{0,5}(?:天|个月|年)/,
 /我站[在队这那他她你]|(?:我家?的|我们家的|我这边的)站长|(?:分享|教你|教程|教大家).{0,6}(?:搭建|开站|部署)|(?:演示|学习|本地部署|练手|自用|不对外)/,
 /(?:怎么|如何|多少钱|谁能|有无|求教).{0,4}(?:收费|搭|开|接|做|搞|运营|维护|注册)|(?:开|做|搭|建).{0,5}站.{0,5}(?:可以吗|多少钱|怎么弄|好做吗)/
]
const seeking=/(?:求|找个?|哪里有|有没有|谁有|蹲个|推荐个?|想要|想买|哪家|哪有).{0,10}(?:站长|中转|推荐|接口|api|渠道|地址|稳定|链接|代理|站)|(?:求|发个|蹲个?|给个).{0,4}(?:链接|地址|站|码)|(?:你们?|这|那个|哪个)的?站.{0,12}(?:吗|么|呢|咋|怎么|如何|[?？])/
const identity=/(?:我|本人)(?:自己|这边)?(?:现在|目前)?(?:就是|也是|是|也当|当)(?:个|一个|一家|小)?(?:ai|模型|api|中转|公益|小|站){0,5}(?:站长|站主)|(?:中转站|api站)?站长(?:在此|路过|来了|报道|报到|在这里)/
const built=[
 /(?:我(?:们|自己|家|这边)?|本人|自家|自己)(?:也|刚|在|已|已经|现在|一直|负责|亲自|目前|正在|是|新){0,4}(?:开|搭建?|建|做|经营|运营|维护|管理)(?:了|着|的|有|个|一个|一家|小|自己的|家|是){0,4}(?:ai|大模型|模型|api|中转|newapi|公益){0,4}(?:小?站|中转|聚合接口平台)/,
 /(?:我|本人)(?:也|自己|是)?(?:开站|建站|做站|搭站)(?:了|已|第|快|有|\d|[一二三四五六七八九十])/,
 /(?:我|本人)(?:自己)?(?:开|做|运营)了?[一二三四五六七八九十\d]+(?:个?月|年)站/
]
const owned=/(?:我们?家?|本人|咱们?|自己|自家|自营|自建|自有|本家|本)(?:自己|在|这边|这里|也|有|个|开|运营|做|刚|的|现成|一个|小){0,6}(?:ai|gpt|大模型|模型|api|newapi|聚合|公益|中转){0,4}站(?!长|在|队|台|着)|自营(?:api|模型)?中转/
const ops=/自助充值|后台|计费|倍率|上游|下游|渠道|额度|上线|接入|维护|调价|运营|用户|客户|开通|余额|分组|对接|招代理|已支持|可用|提供|开放|欢迎|可以试|来试|来测|跑了|更新|已接|加了|支持|补偿/
const offers=[
 /(?:我(?:们|家|这边|这里)?|这边|本家)(?:现有|可|能|可以|有|提供|支持|做|长期|自有|稳定|在做|专做|开放|主营|接){1,4}.{0,10}(?:api|模型接口|接口|渠道|中转|上游|低倍率|自助充值|代理|额度|批量接入)/,
 /(?:可(?:以)?接|可供|提供|支持|开放|自营|招募?|自建|对外开放).{0,7}(?:api|接口|渠道|代理|自助充值|上游|模型接入|按量计费)/,
 /(?:api|接口|渠道|中转站).{0,8}(?:开放接入|招代理|可接入|可对接|可试用|找代理|欢迎测试|找上游|私我)/,
 /(?:试试|来|看下|看看|用用|用)(?:我们|我家|我的|我这)(?:站|的|边)?(?:吧|呀|哦|$|[，,。])/
]

// General model discussions often have no "中转站" in the title. A model
// reference permits explicit business claims, never bare prices or "我有".
const modelTopic=/gpt|claude|cluade|克劳德|gemini|codex|openai|deepseek|大模型|模型接口|模型聚合|ccmax|ccpro|opus|sonnet|oai中转|token中转|ai接口|ai编程|大语言模型/
const indirectTopic=/倍率|号池|官转|中转|上游|下游|直连|注入|接口|api|token|令牌|反代/
const explicitStation=[
 /(?:我(?:们)?(?:家|这边|这里|自己)?|自家|本家|咱家|自营|自有)(?:的|做的|是做|就是|也做|主做|在做|是|开的|有个){0,3}(?:模型|api|ai|gpt|claude|codex|聚合){0,3}中转(?!费|钱|商家|网站推荐)/,
 /(?:自建|自营|自搭|自己搭建?|自己开的|我们运营的)(?:的|了|个|一个|一家|小|模型|api|ai){0,5}中转(?:站|平台|服务)?/,
 /(?:我|自家|我们).{0,4}(?:中转|聚合站|公益站|api站).{0,4}(?:自建|自己搭|我们搭|自己开|自营)/,
 /(?:我|本人)(?:也|自己)?(?:在做|做的?是|做|经营|运营|开)(?:了|一个|家|的){0,3}(?:api|模型|ai|大模型)?(?:转发平台|聚合平台|接口站|镜像站)/
]
const pool=/(?:自家|自建|我家|我们?的|自有|自己搭建?|我(?:们)?搭建?)(?:的|了|个|有|一个|独立|专属|官方|自建|claude|克劳德|cc|大|小){0,5}号池/
const commerce=/(?:接|供|只做|只接|对接|主要给|只给|服务于?)(?:企业|大客|对公|下游|中转站)|下游来|接中转|找下游|量大.{0,5}(?:可谈|优惠|管饱|联系)|长期供货|可对公|可开(?:发)?票|可签.{0,4}协议|起售|连续供货|招(?:募)?代理|接散户|不接散户/
const trial=/可试吃|欢迎体验|欢迎来测|试试我(?:咯|吧|呀)|(?:可(?:以)?|支持|开放|提供|签到|来|欢迎|需要|有)(?:免费|先|试用|测试|申请|领取|体验){0,3}(?:试用|测试|试跑|试用额度|测试额度)|(?:免费|限时)试用|(?:送|赠|发放).{0,6}(?:额度|兑换券|token)|来测(?:试|下|一下|啊|吧|$)|(?:有需要|需要的).{0,6}(?:联系|来|找我)|试试我的/
const directOffer=/(?:我(?:们)?(?:的|这个|这里|这边|家|这|自己|头像这里|公司|家做)?|本家|自家)(?:就|绝对|有|是|只做|做|倒是|现在|可以|也|纯|提供|主要){0,3}(?:不[掺参惨](?:水|假)?|满血|纯血|中转|镜像站|号池|官转|直连|自建|[0-9.]+(?:倍|x)|claude|cluade|codex|gpt)/
const pitch=/不[掺参惨兑]水|不掺假|满血|纯血|官转|官key|直连|自建|号池|中转|[0-9.]+(?:倍率|x)|0注入|零注入|掺水.{0,3}(?:退|赔)/
const invitation=/有需要的吗|有人(?:要|用|来|试|测|蹬)|要不要(?:试|测)|要(?:测|试)(?:一下|下)?吗|你来(?:试|测)|来人|欢迎测试/
const supplier=/源头|供货|批发|接中转|供企业|供下游|渠道商|找下游/
const setup=/(?:我(?:们)?(?:自己)?|^自己|和.{1,5}一起)(?:搭建?|建|开|做)(?:的|了一个|了个|的一个)(?:$|[，,。！!]|现在|自己|来|可|给)|(?:一起|自己)搭的.{0,6}来(?:试|找)/
const match=(level,reason,kind,weight)=>({level,reason,kind,weight})
const confirmed=(reason,kind='自营站点')=>match('confirmed',reason,kind,5)
const possible=(reason,kind,weight=2)=>match('possible',reason,kind,weight)

export function signalFor(source,personName=''){
 const text=compact(source.text)
 const context=compact([source.title,source.parentText].join(' '))
 if(!text||unrelated.test(text))return
 // A referral by a customer is searchable, but is not an ownership claim.
 if(/(?:多上游|自有上游|中转渠道|api渠道|聚合接口|号池).{0,18}(?:需要说一声|需要的来|需要可以找我|需要的联系我)/.test(text)&&!/[?？]/.test(text)
   &&(field.test(context)||modelTopic.test(context)||modelTopic.test(text)))
  return possible('提到渠道并邀请联系，未说明自己运营站点','渠道推荐',1)
 if(deny.some(pattern=>pattern.test(text)))return
 const topic=unrelated.test(context)?'':context
 const stationTopic=field.test(text)||field.test(topic)
 const models=modelTopic.test(text)||modelTopic.test(topic)
 const branded=/中转|聚合|api|号池|站长|token/i.test(personName)
 if(!stationTopic&&!models&&!(branded&&indirectTopic.test(text)))return
 const isQuestion=/[?？]|(?:吗|么|求带|求推荐|怎么弄|怎么搞|多少钱|怎么样|靠谱吗)[啊呀呢吧!。]*$/.test(text)
 const sellingQuestion=invitation.test(text)&&(directOffer.test(text)||pitch.test(text))
 if(isQuestion&&!sellingQuestion)return
 if(/求(?:一个|个|站|发)|有没有|哪有|谁有|谁能|给个链接|帮忙推荐|想找个站|蹲个站|你们?的站|要个链接|想买|想试用|怎么卖/.test(text)&&!identity.test(text))return
 if(/(?:不是|并非|不做|从不|没有|没做|没开).{0,5}(?:号池|中转|api站|站长)|(?:别人|朋友|同事|他|她)(?:在|自己)?(?:搭|建|开的)/.test(text))return
 if(/(?:自建|自搭|自己搭建?|自己建|我开|我建|我搭).{0,8}(?:中转|号池|小站|api站|公益站)/.test(text)&&
    /科研|课题组|同门|导师|同学在用|团队内部|同事在用|同事也|自家用|只给朋友|给朋友用|自己用/.test(text)&&
    !/对外开放|接受注册|已经上线|招代理|对接企业|自助充值/.test(text))
  return possible('提及自己搭建的服务，是否对外开放尚不明确','自行搭建',4)
 if(identity.test(text)&&!isQuestion)return confirmed('本人在评论中自称站长','自称站长')
 if(built.some(pattern=>pattern.test(text))&&!isQuestion)return confirmed('本人提到搭建或运营站点')
 const explicit=explicitStation.some(pattern=>pattern.test(text))
 if(/(?:我的|我这边的|我现在的)中转/.test(text)&&!/(?:自建|自营|自搭|自己搭|我开|我做|经营|运营|客户|对接企业|充值入口|上线|对外|招代理|来测试|欢迎试用)/.test(text)){
  if(/切到|偶尔会|估计|好像|有时候|偷偷|掉线|变成|感觉|买的|降智|没用|被封|总是|一直在|也会|经常|扣费/.test(text))return
  return possible('提及自己的中转服务，当前发言不足以判定是否为经营者','归属待核实',2)
 }
 if(/(?:我家|自建|自营|自家).{0,8}中转(?:站)?[，,！!。]?.{0,10}(?:需要的来|来试|可测试|对外开放|欢迎)/.test(text)&&!isQuestion)
  return confirmed('明确提到自建中转并提供服务')
 if(explicit&&!isQuestion&&!/我有(?:个|一个)?中转|我这(?:边|里)?有中转/.test(text))
  return confirmed('本人说明在做中转或自建了中转服务')
 if(owned.test(text)&&ops.test(text)&&!isQuestion)return confirmed('本人提到自己的站点及运营细节')
 if(seeking.test(text)||/哪里|哪家|求推荐|能不能发|给个|求个|怎么买|想要一个|怎么用|帮我|请问|我想用|我也试|让我试|来个.{0,5}(?:满血|稳定|链接|不掺)|谁有/.test(text))return
 // "我有个站" can describe a customer's subscription or benchmark.
 if(/我有(?:个|一个|家|一家)(?:中转|api)?站/.test(text)&&/(?:指纹|实测|测了|去测|测出来|做出来|生成的|跑出来|被骗|不好用|垃圾|不可信|扣费|买的|买了|抽风)/.test(text))return
 if(pool.test(text))return possible('本人提到自有号池，需区分站长和上游供货方','自建号池',4)
 if(owned.test(text)||/(?:我有|我开|自建)(?:个|一个)?镜像站/.test(text))
  return possible('本人提到自己的站点，经营情况待核实','自有站点',4)
 if(!stationTopic&&!indirectTopic.test(text)&&!branded)return
 if(/^(?:我|我的)?[0-9.]+(?:x|倍率|倍)$/.test(text))return
 if(/(?:测评|对比|评测|调用量|做统计)网站|(?:别人|他们|他家|这家|这平台|那家|这站).{0,10}(?:支持|试用|提供|倍率|不掺水)|给我来|买来的|推荐的|我这有个一直用|以前用/.test(text))return
 if(stationTopic&&/免费额度.{0,5}支持测试|(?:中转站|api中转).{0,8}(?:包售后|支持试用)|包售后.{0,5}中转站|我主页.{0,5}(?:满血|中转|号池)|我有.{0,8}可以找我|我.{0,3}欢迎来测|(?:来试|试试)我(?:吧|咯|呀)|欢迎试用.{0,6}(?:中转|api)/.test(text))
  return possible('在中转讨论中主动展示服务或提供试用','服务邀约',3)
 if(commerce.test(text)&&!/(?:别人|别家|一般人|听说|很多家|其他人|市面上|据说)/.test(text)){
  if(supplier.test(text)&&!directOffer.test(text))
   return possible('提及向中转站或企业供货，可能是上游','渠道供货',1)
  return possible('提到对接客户、企业报价或批量合作，需核实站点归属','对外接入',3)
 }
 if(stationTopic&&setup.test(text))return possible('本人提到自行搭建，尚未确认是否对外运营','自行搭建',3)
 if(offers.some(pattern=>pattern.test(text))&&!/(?:我用|我在用|我之前用|我使用|我买|别人|他家|你家|他这|这家|他有|这个站|推荐一家|我找|用户需要)/.test(text))
  return possible('提供接口或邀请使用自己的服务，站点归属待核实','服务邀约',3)
 if(trial.test(text)&&(pitch.test(text)||directOffer.test(text)||branded||/我给|我这|我的|我家|我有|本人|送.{0,4}额度|试用额度/.test(text)))
  return possible('主动提供测试、额度或试用，需核实是否自营','邀请试用',3)
 if(directOffer.test(text)&&(pitch.test(text)||commerce.test(text)||sellingQuestion||/我头像|我这有.{0,8}(?:api|模型)|客户/.test(text)))
  return possible('以提供方口吻介绍模型质量或倍率，需核实身份','服务报价',2)
 if((sellingQuestion||/来人|联系我|速度来|找我|加我|全额退/.test(text))&&pitch.test(text))
  return possible('提及具体服务并主动邀请联系或测试','服务邀约',2)
 if(stationTopic&&/中转站|api中转/.test(text)&&/(?:https?:\/\/|[a-z0-9-]+\.(?:com|ai|cn|net|top|cc|org|io)(?:\b|\/))/.test(text)&&/满血|欢迎|保真|不掺|优惠|试用|扫码|官网/.test(text))
  return possible('评论中展示了中转服务地址及卖点，需核实归属','服务展示',2)
 if(stationTopic&&branded&&pitch.test(text)&&/(?:倍率|全额退|全额赔|可用|长期|成本|便宜|供应|源头|低价)/.test(text))
  return possible('昵称含接口业务信息，评论提及服务报价，需核实身份','业务线索',1)
}

export function localOperators(people){
 const matches=[]
 for(const person of people){
  let best
  for(const [sourceIndex,source] of person.sources.entries()){
   const signal=signalFor(source,person.name)
   if(signal&&(!best||signal.weight>best.weight)){
    best={...person,...signal,sourceIndex,evidence:source.text}
    if(best.level==='confirmed')break
   }
  }
  if(best)matches.push(best)
 }
 const copies=new Map()
 for(const match of matches){
  const key=compact(match.evidence)
  copies.set(key,(copies.get(key)||0)+1)
 }
 for(const match of matches){
  const key=compact(match.evidence),count=copies.get(key)
  if(count>=2&&key.length>=20){
   match.sameText=count
   match.reason+='。有 '+count+' 个账号使用相同文案'
   if(match.level==='confirmed'){
    match.level='possible'
    match.kind='重复文案'
    match.weight=2
   }
  }
 }
 for(const match of matches)if(match.weight<=2)match.level='clue'
 return rank(matches)
}

export function rank(matches){
 return matches.sort((a,b)=>Number(b.level==='confirmed')-Number(a.level==='confirmed')||
  (b.weight||0)-(a.weight||0)||b.sources.length-a.sources.length)
}

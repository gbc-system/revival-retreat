/* Public common schedule, stored separately from private assignments. */
(function(G){'use strict';
const $=UI.$, blank=()=>Array.from({length:3},()=>({date:'',items:[]}));
const dateOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const timeOK=s=>typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s);
function clean(input){RV.assert(Array.isArray(input)&&input.length===3,'DAY 1~3 형식을 확인해 주세요.');const days=input.map((d,n)=>{RV.assert(d&&typeof d.date==='string'&&(!d.date||dateOK(d.date))&&Array.isArray(d.items)&&d.items.length<=80,`DAY ${n+1} 날짜 및 일정(최대 80개)을 확인해 주세요.`);RV.assert(!d.items.length||d.date,`DAY ${n+1} 날짜를 입력해 주세요.`);return {date:d.date,items:d.items.map((i,j)=>{RV.assert(i&&timeOK(i.start)&&typeof i.end==='string'&&(!i.end||timeOK(i.end)&&i.end!==i.start)&&typeof i.title==='string'&&i.title.trim().length>0&&i.title.trim().length<=150&&typeof i.place==='string'&&i.place.trim().length<=150,`DAY ${n+1}의 ${j+1}번째 일정: 시작 시각·일정명을 입력하고 종료 시각을 확인해 주세요.`);return {start:i.start,end:i.end,title:i.title.trim(),place:i.place.trim()}})}});for(const d of days)timeline(d);const dates=days.map(d=>d.date).filter(Boolean);RV.assert(dates.every((d,i)=>!i||d>dates[i-1]),'DAY 날짜는 중복 없이 시간순으로 입력해 주세요.');return days;}
// A DAY is an ordered retreat program; its final items may run after midnight.
function timeline(day){
 const base=day.date?Date.parse(day.date+'T00:00:00+09:00'):0;let offset=0,previous='';
 const items=day.items.map(item=>{
  if(previous&&item.start<previous)offset+=1440;
  RV.assert(offset<=1440,'한 DAY에서 자정을 여러 번 넘을 수 없습니다. 일정 등록 순서를 확인해 주세요.');
  previous=item.start;
  const minute=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
  const start=offset+minute(item.start),end=item.end?offset+minute(item.end)+(item.end<item.start?1440:0):null;
  RV.assert(end===null||end<2880,'한 DAY의 일정은 다음 날 안에 종료되어야 합니다.');
  return {...item,afterMidnight:offset>0,endAfterMidnight:end!==null&&end>=1440,startAt:base+start*60000,endAt:end===null?null:base+end*60000};
 });
 return items.map((item,i)=>({...item,endAt:item.endAt??items.slice(i+1).find(x=>x.startAt>item.startAt)?.startAt??item.startAt+60000}));
}
function selectDay(days,now=Date.now()){
 const ongoing=days.findIndex(d=>{const items=timeline(d);return items.length&&now>=items[0].startAt&&now<Math.max(...items.map(i=>i.endAt))});
 if(ongoing>=0)return ongoing;
 const date=new Date(now+9*3600000).toISOString().slice(0,10),today=days.findIndex(d=>d.date===date);
 return today>=0?today:0;
}
function checked(v,event){RV.assert(v&&v.event===event&&Number.isSafeInteger(v.revision)&&v.revision>=0&&Number.isSafeInteger(v.updated)&&v.updated>=0,'일정표 응답을 확인하지 못했습니다.');return {...v,days:clean(v.days)}}
const stamp=seconds=>new Date(seconds*1000).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
const dayLabel=date=>date?new Date(date+'T00:00:00+09:00').toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric',weekday:'short'}):'날짜 미정';
function kst(){const s=new Date(Date.now()+9*3600000).toISOString();return {date:s.slice(0,10),time:s.slice(11,16)}}
if($('scheduleView')){
 const schedulePoll=Lookup.poll();let selected=0,autoDay=true,tab='assignment',data=null,eventId='',pending=null,notice='',verifiedAt=0,generation=0;
 const key=event=>'commonSchedule:'+event;
 const session=()=>typeof record!=='undefined'?record?.session:null;
 const conf=()=>session()?.config;
 function render(){if(!data&&eventId==='')return;const days=data?.days||blank(),now=Date.now();if(autoDay)selected=selectDay(days,now);$('dayTabs').replaceChildren();days.forEach((d,i)=>{const b=UI.node('button',undefined,'schedule-day');b.type='button';b.setAttribute('aria-pressed',String(i===selected));b.append(UI.node('strong','DAY '+(i+1)),UI.node('span',dayLabel(d.date)));b.onclick=()=>{autoDay=false;selected=i;render()};$('dayTabs').append(b)});const day=days[selected];$('scheduleRows').replaceChildren();for(const item of timeline(day)){const active=now>=item.startAt&&now<item.endAt;const card=UI.node('article',undefined,'schedule-item'+(active?' is-current':''));const timing=UI.node('div',undefined,'schedule-time');timing.append(UI.node('strong',item.start));if(item.afterMidnight)timing.append(UI.node('small','새벽 일정'));if(item.end)timing.append(UI.node('small','~ '+item.end+(item.endAfterMidnight?' (새벽)':'')));const content=UI.node('div',undefined,'schedule-copy');content.append(UI.node('strong',item.title));if(item.place)content.append(UI.node('span',item.place));if(active)content.append(UI.node('span','진행 중','schedule-current'));card.append(timing,content);$('scheduleRows').append(card)}if(!day.items.length)$('scheduleRows').append(UI.node('div',data?'등록된 일정이 없습니다.':'일정표를 아직 저장하지 못했습니다. 인터넷 연결 후 최신 일정을 확인해 주세요.','schedule-empty'));$('scheduleStatus').textContent=[notice,data?.updated?'최종 수정: '+stamp(data.updated):data?'일정 등록 대기':''].filter(Boolean).join(' · ');$('scheduleRefresh').disabled=!navigator.onLine||!!pending;}
 function choose(value){tab=value;$('assignmentView').hidden=value!=='assignment';$('scheduleView').hidden=value!=='schedule';$('assignmentTab').setAttribute('aria-pressed',String(value==='assignment'));$('scheduleTab').setAttribute('aria-pressed',String(value==='schedule'));if(value==='schedule'){render();sync(conf());}window.scrollTo(0,0)}
 async function sync(config,{force=false}={}){if(!config||!config.event)return false;const event=config.event;if(eventId!==event){schedulePoll.reset();eventId=event;generation++;data=null;selected=0;autoDay=true;notice='';verifiedAt=0;pending=null}const gen=generation;if(pending)return pending;if(!force&&!schedulePoll.due())return !!data;let resolveTask;const task=new Promise(ok=>resolveTask=ok);pending=task;render();let success=false;try{if(!data){const saved=await Store.get(key(event));if(saved&&generation===gen){data=checked(saved,event);if(autoDay)selected=selectDay(data.days);}}if(!navigator.onLine){notice='오프라인 · 저장된 일정';success=!!data;return success}if(!force&&data&&Date.now()-(data.verifiedAt||0)<Lookup.POLL_MS){verifiedAt=Math.floor(data.verifiedAt/1000);notice='일정 확인: '+stamp(verifiedAt);success=true;return true;}schedulePoll.start();notice='최신 일정 확인 중';render();const result=checked(await Lookup.public(config,'schedule'),event);if(gen!==generation)return false;if(data&&result.revision<data.revision){notice='서버 확인 실패 · 저장된 일정 유지';return false}if(!data||result.revision>=data.revision){result.verifiedAt=Date.now();await Store.set(key(event),result);if(gen!==generation)return false;const initial=!data||data.revision===0;data=result;if(initial){if(autoDay)selected=selectDay(data.days);}}verifiedAt=Math.floor(Date.now()/1000);notice='일정 확인 완료: '+stamp(verifiedAt);schedulePoll.success();success=true;return true;}catch(e){if(gen===generation){schedulePoll.failure(e);notice=data?'저장된 일정 · 온라인 갱신 실패':'일정표를 불러오지 못했습니다.';}return false}finally{if(gen===generation){pending=null;render()}resolveTask(success)}}
 G.Schedule={prime:sync,async offlineReady(config){try{RV.assert(config?.event,'수련회 설정을 확인하세요.');checked(await Store.get(key(config.event)),config.event);return true}catch{return false}}};$('assignmentTab').onclick=()=>choose('assignment');$('scheduleTab').onclick=()=>choose('schedule');$('scheduleRefresh').onclick=()=>sync(conf(),{force:true});
 let activeSession=false;const observe=()=>{const open=!$('myInfo').hidden&&!!session();if(open&&!activeSession){activeSession=true;sync(conf())}else if(!open&&activeSession){activeSession=false;generation++;pending=null;eventId='';data=null;notice='';choose('assignment')}};new MutationObserver(observe).observe($('myInfo'),{attributes:true,attributeFilter:['hidden']});observe();
 addEventListener('online',()=>{if(session())sync(conf())});addEventListener('focus',()=>{if(session())sync(conf())});addEventListener('pageshow',()=>{if(session())sync(conf())});addEventListener('offline',()=>{notice='오프라인 · 저장된 일정'+(verifiedAt?' · 마지막 확인: '+stamp(verifiedAt):'');render()});document.addEventListener('visibilitychange',()=>{if(!document.hidden&&session())sync(conf())});setInterval(()=>{if(!document.hidden&&session()&&tab==='schedule'&&navigator.onLine)sync(conf())},60000);setInterval(()=>{if(!document.hidden&&tab==='schedule')render()},60000);
}
if($('scheduleAdmin')){
 let revision=null,draft=blank(),dirty=false,busy=false,epoch=0,active=false;const expanded=[false,false,false];
 function connected(){return !!Cloud.session&&!Cloud.offline&&navigator.onLine&&!$('workspace').hidden}
 function buttons(){$('scheduleSave').textContent=busy?'서버 처리 중…':'일정 저장·즉시 반영';$('scheduleSave').setAttribute('aria-busy',String(busy));$('scheduleSave').disabled=busy||revision===null||!connected();$('scheduleLoad').disabled=busy||!connected();$('scheduleDays').querySelectorAll('input,button').forEach(el=>el.disabled=busy||revision===null||!connected()||el.dataset.edge==='true')}
 function status(s,kind='info'){for(const id of ['scheduleAdminStatus','scheduleSaveStatus']){const el=$(id);if(el){el.textContent=s;el.dataset.state=kind}}buttons()}
 function failure(err){if(err.status===404)return '일정표 서버 기능을 찾지 못했습니다. Cloudflare Worker 최신 코드를 배포했는지 확인해 주세요.';if(err.status===401)return '관리자 인증이 만료되었거나 비밀번호가 변경되었습니다. 입력한 일정을 별도로 기록한 후 다시 로그인해 주세요.';if(err.name==='AbortError')return '서버 응답 시간이 초과되었습니다. 저장 여부를 서버에서 다시 확인해 주세요.';return err.message||'서버 연결 오류';}
 function field(parent,caption,type,value,onchange,placeholder=''){const label=UI.node('label',caption);const input=UI.node('input');input.type=type;input.value=value;input.placeholder=placeholder;if(type==='text')input.maxLength=150;input.oninput=()=>{onchange(input.value);dirty=true;status('저장하지 않은 변경이 있습니다.')};label.append(input);parent.append(label);return input}
 function captureDraft(){draft=[...$('scheduleDays').querySelectorAll('.schedule-edit-day')].map(section=>({date:section.querySelector('input[type="date"]').value,items:[...section.querySelectorAll('.schedule-edit-row')].map(row=>{const inputs=[...row.querySelectorAll('input')];return {start:inputs[0].value,end:inputs[1].value,title:inputs[2].value,place:inputs[3].value}})}))}
 function editRows(day,action,index){
  captureDraft();const items=draft[day].items;let focus=index;
  if(action==='insert'){if(items.length>=80){status('DAY별 최대 80개 일정을 등록할 수 있습니다.','error');return}items.splice(index,0,{start:'',end:'',title:'',place:''})}
  else if(action==='remove'){items.splice(index,1);focus=Math.min(index,items.length-1)}
  else{const target=index+(action==='up'?-1:1);if(target<0||target>=items.length)return;[items[index],items[target]]=[items[target],items[index]];focus=target}
  dirty=true;expanded[day]=true;draw();status(action==='insert'?'새 일정을 추가했습니다. 입력 후 저장해 주세요.':action==='remove'?'일정을 삭제했습니다. 저장 전까지 서버 일정은 유지됩니다.':'일정 순서를 옮겼습니다. 시간과 순서를 확인한 뒤 저장해 주세요.');
  const rows=$('scheduleDays').querySelectorAll('.schedule-edit-day')[day].querySelectorAll('.schedule-edit-row');rows[focus]?.querySelectorAll('input')[2]?.focus();
 }
 function draw(){const root=$('scheduleDays');root.replaceChildren();draft.forEach((d,i)=>{
  const section=UI.node('details',undefined,'schedule-edit-day');section.open=expanded[i];section.ontoggle=()=>{if(section.isConnected)expanded[i]=section.open};
  const summary=UI.node('summary',undefined,'schedule-edit-summary');summary.append(UI.node('strong','DAY '+(i+1)),UI.node('span',dayLabel(d.date)+' · '+d.items.length+'개 일정'),UI.node('small','접기 / 펼치기'));section.append(summary);
  const body=UI.node('div',undefined,'schedule-edit-body'),head=UI.node('div',undefined,'schedule-edit-heading');field(head,'날짜','date',d.date,v=>{d.date=v;summary.querySelector('span').textContent=dayLabel(v)+' · '+d.items.length+'개 일정'});body.append(head);
  body.append(UI.node('p','등록한 순서대로 표시됩니다. ↑ ↓로 위치를 바꾸거나 ‘여기에 추가’로 중간에 넣으세요. 자정 이후 새벽 일정도 같은 DAY에 이어서 입력합니다.','schedule-order-note'));
  const rows=UI.node('div',undefined,'schedule-edit-rows');d.items.forEach((item,j)=>{
   const row=UI.node('div',undefined,'schedule-edit-row');row.setAttribute('aria-label',`DAY ${i+1} ${j+1}번째 일정`);
   const order=UI.node('div',undefined,'schedule-row-heading');order.append(UI.node('strong',String(j+1).padStart(2,'0')));const moves=UI.node('div',undefined,'schedule-row-moves');
   for(const [action,label] of [['up','↑'],['down','↓']]){const btn=UI.node('button',label,'secondary schedule-move');btn.type='button';btn.setAttribute('aria-label',`DAY ${i+1} ${j+1}번째 일정 ${action==='up'?'위로':'아래로'} 이동`);btn.dataset.edge=String(action==='up'?j===0:j===d.items.length-1);btn.onclick=()=>editRows(i,action,j);moves.append(btn)}order.append(moves);row.append(order);
   field(row,'시작','time',item.start,v=>item.start=v);field(row,'종료 (선택)','time',item.end,v=>item.end=v);field(row,'일정명','text',item.title,v=>item.title=v,'예: 저녁 집회');field(row,'장소 (선택)','text',item.place,v=>item.place=v,'예: 본당');
   const actions=UI.node('div',undefined,'schedule-row-actions');for(const [action,label] of [['insert','+ 여기에 추가'],['remove','삭제']]){const btn=UI.node('button',label,'secondary schedule-remove');btn.type='button';btn.setAttribute('aria-label',`DAY ${i+1} ${j+1}번째 일정 ${action==='insert'?'앞에 추가':'삭제'}`);btn.onclick=()=>editRows(i,action,j);actions.append(btn)}row.append(actions);rows.append(row)
  });body.append(rows);const add=UI.node('button','+ 마지막에 일정 추가','secondary schedule-append');add.type='button';add.onclick=()=>editRows(i,'insert',d.items.length);body.append(add);section.append(body);root.append(section)
 });buttons()}

 async function load(){if(busy||!connected())return;if(dirty&&!confirm('저장하지 않은 일정 변경을 취소하고 서버 자료를 불러올까요?'))return;const token=Cloud.session.token,e=epoch;busy=true;status('서버 일정표를 불러오는 중입니다.');try{const v=checked(await Cloud.call('/admin/schedule',{token,action:'read'}),Cloud.config.event);if(e!==epoch)return;revision=v.revision;draft=v.days;dirty=false;draw();status(v.updated?'저장 완료 · '+stamp(v.updated):'아직 등록된 일정이 없습니다. 날짜와 일정을 입력해 주세요.')}catch(err){if(e===epoch)status('일정표 불러오기 실패: '+failure(err),'error')}finally{if(e===epoch){busy=false;buttons()}}}
 $('scheduleLoad').onclick=load;
 function readForm(){
   return [...$('scheduleDays').querySelectorAll('.schedule-edit-day')].map((section,n)=>{
     const date=section.querySelector('input[type="date"]');
     if(date.validity?.badInput){date.focus();throw Error(`DAY ${n+1} 날짜를 끝까지 입력해 주세요.`)}
     return {date:date.value,items:[...section.querySelectorAll('.schedule-edit-row')].map((row,j)=>{
       const inputs=[...row.querySelectorAll('input')];
       for(const el of inputs)if(el.validity?.valid===false){el.focus();throw Error(`DAY ${n+1}의 ${j+1}번째 일정: 입력값을 확인해 주세요. ${el.validationMessage||''}`)}
       return {start:inputs[0].value,end:inputs[1].value,title:inputs[2].value,place:inputs[3].value};
     })};
   });
 }
 function saveError(message){status(message,'error');UI.toast(message,true);}
 async function saveSchedule(e){
   e?.preventDefault();if(busy)return;
   status('입력한 일정표를 확인하고 있습니다.','pending');
   if(!connected()||revision===null){saveError('온라인 관리자 로그인 후 서버 일정을 먼저 불러와 주세요.');return}
   let days;try{draft=readForm();days=clean(draft)}catch(err){saveError('저장할 수 없습니다: '+err.message);return}
   const token=Cloud.session.token,currentEpoch=epoch;busy=true;
   status('서버에 일정표를 저장하고 있습니다. 잠시만 기다려 주세요.','pending');
   let accepted=false;
   try{
     const v=checked(await Cloud.call('/admin/schedule',{token,action:'save',scheduleRevision:revision,days}),Cloud.config.event);
     if(currentEpoch!==epoch)return;
     accepted=true;revision=v.revision;draft=v.days;dirty=false;draw();
     status('서버 저장 완료 · 참가자 조회 확인 중','pending');
     const visible=checked(await Lookup.public(Cloud.config,'schedule'),Cloud.config.event);
     if(currentEpoch!==epoch)return;
     RV.assert(visible.revision===v.revision&&RV.canon(visible.days)===RV.canon(v.days),'참가자 일정이 저장된 버전과 다릅니다. 다른 운영진의 변경 여부를 확인해 주세요.');
     status('저장 완료 · 참가자 화면 반영 완료 (일정 V'+v.revision+') · '+stamp(v.updated),'success');
     UI.toast('일정표 저장 및 참가자 화면 반영 완료. 온라인 참가자는 일정표를 열거나 자동 갱신 시 확인할 수 있습니다.');
   }catch(err){if(currentEpoch===epoch)saveError((accepted?'서버 저장 완료 · 참가자 조회 확인 실패: ':'저장 확인 실패: ')+failure(err))}
   finally{if(currentEpoch===epoch){busy=false;buttons()}}
 }
 // Validate explicitly so an incomplete native date/time field never silently blocks the button.
 $('scheduleForm').noValidate=true;
 $('scheduleSave').onclick=saveSchedule;
 $('scheduleForm').onsubmit=saveSchedule;
 function observe(){const open=!$('workspace').hidden;if(open&&!active){active=true;expanded.fill(false);epoch++;revision=null;draft=blank();dirty=false;busy=false;draw();if(connected())load();else status('온라인 관리자 로그인 후 일정을 관리할 수 있습니다.')}else if(!open&&active){active=false;epoch++;revision=null;draft=blank();dirty=false;busy=false;$('scheduleDays').replaceChildren();buttons()}else if(open&&active){buttons()}};
 new MutationObserver(observe).observe($('workspace'),{attributes:true,attributeFilter:['hidden']});addEventListener('online',()=>{buttons();if(active&&revision===null&&connected())load()});addEventListener('offline',()=>status('오프라인에서는 일정을 수정할 수 없습니다.'));window.addEventListener('beforeunload',e=>{if(dirty&&active){e.preventDefault();e.returnValue=''}});observe();
}
if(typeof module!=='undefined')module.exports={clean,kst,timeline,selectDay};
})(globalThis);

/* Public, fictional demo only. Never calls authentication, account or reflection APIs. */
(function(G){'use strict';const salt='AAAAAAAAAAAAAAAAAAAAAA',name='체험목회자';
const samples=[
 ['1청년처','김하늘','1조','믿음이 다시 살아나고 싶어요. 말씀을 읽고 기도하는 기쁨을 회복하고 싶습니다.'],
 ['1청년처','이서준','2조','진로에 대한 불안을 내려놓고, 하나님이 주신 길을 담대하게 걸어가고 싶어요.'],
 ['1청년처','박지우','3조','가족과의 관계가 따뜻해졌으면 좋겠어요. 먼저 다가가고 사랑을 표현하고 싶습니다.'],
 ['1청년처','정다은','4조','주변 사람과 비교하는 마음 대신, 하나님이 지으신 나를 소중하게 여기고 싶어요.'],
 ['1청년처','최도윤','5조','예배에 집중하는 마음이 살아나고 싶습니다. 익숙함 속에서도 감사하며 예배하고 싶어요.'],
 ['2청년처','한서연','11조','직장생활로 지친 마음이 회복되기를 바라요. 일상에서도 하나님과 동행하고 싶습니다.'],
 ['2청년처','윤지호','12조','혼자 고민을 안고 있기보다 공동체에 마음을 열고, 서로 의지하며 신앙생활을 하고 싶어요.'],
 ['2청년처','임수빈','13조','미루고 있던 용기를 내고 싶습니다. 새로운 도전 앞에서 두려움보다 믿음을 선택하고 싶어요.'],
 ['2청년처','조현우','14조','말로 상처 주는 습관을 돌아보고 싶어요. 상대방을 이해하고 따뜻하게 말하는 사람이 되고 싶습니다.'],
 ['2청년처','신예은','15조','분주한 생활 속에서 놓쳤던 기도를 다시 시작하고 싶어요. 매일 하나님께 마음을 나누고 싶습니다.'],
 ['3청년처','오민준','21조','오랫동안 품고 있던 서운함을 내려놓고 싶어요. 용서하며 자유로워지는 마음을 배우고 싶습니다.'],
 ['3청년처','유채원','22조','하나님이 주신 은사와 비전을 다시 발견하고 싶어요. 제가 있는 자리에서 기쁘게 섬기고 싶습니다.'],
 ['3청년처','강시온','23조','지친 몸과 마음을 돌보는 여유를 회복하고 싶습니다. 쉼 가운데 하나님을 깊이 만나고 싶어요.'],
 ['3청년처','백주원','24조','작은 일에도 감사하는 마음이 살아나기를 바라요. 오늘의 삶에 주신 은혜를 발견하고 싶습니다.'],
 ['3청년처','문지안','25조','신앙과 삶이 자연스럽게 이어지면 좋겠습니다. 배운 말씀을 관계와 일상에서 실천하고 싶어요.']
];
let config=null,expected=null;
const C={config:null,async setup(){if(config)return config;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);try{const response=await fetch('./published/config.json',{cache:'no-store',signal:controller.signal});if(!response.ok)throw Error('일정표 연결 정보를 불러오지 못했습니다.');config=await response.json();C.config=config;return config}finally{clearTimeout(timer)}},async call(route,p){if(!config)await C.setup();if(!['/pastor/info','/pastor/login','/pastor/read'].includes(route))throw Error('체험 화면에서는 운영 자료를 수정할 수 없습니다.');if(route==='/pastor/info')return {event:config.event,salt};if(!expected)expected=PastorAuth.credential('2027',config.event,salt);if(String(p.name||'').normalize('NFC').replace(/\s/g,'')!==name||p.credential!==await expected){const error=Error('체험용 성명은 ‘체험목회자’, 비밀번호는 ‘2027’입니다.');error.status=401;throw error}if(route==='/pastor/login')return {ok:true,name:name+' · 체험',departments:['1청년처','2청년처','3청년처','4청년처']};const now=Math.floor(Date.now()/1000);return {enabled:true,departments:['1청년처','2청년처','3청년처','4청년처'],unassigned:0,checkedAt:now,rows:samples.map(([department,name,group,text],i)=>({department,name,group,text,updated:now-i*300}))}}};
G.Cloud=C;
})(globalThis);

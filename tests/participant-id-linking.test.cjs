// Run from the repository root with Node 22+ and Python 3. No live API or credentials.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process'),assert=require('node:assert/strict');
global.crypto=require('node:crypto').webcrypto;
const root=process.cwd(),temp=fs.mkdtempSync(path.join(os.tmpdir(),'revival-id-test-'));
function source(rel){if(process.env.RV_TEST_SITE)return path.resolve(process.env.RV_TEST_SITE,rel);const override=path.join(root,'site-overrides',rel);if(fs.existsSync(override))return override;const dest=path.join(temp,rel);cp.execFileSync('python3',['-c','import pathlib,sys,zipfile; p=pathlib.Path(sys.argv[2]); p.parent.mkdir(parents=True,exist_ok=True); p.write_bytes(zipfile.ZipFile("site.zip").read(sys.argv[1]))',rel,dest],{cwd:root});return dest;}
(async()=>{
 global.fflate=require(source('vendor/fflate.js'));global.XLSX=require(source('vendor/xlsx.full.min.js'));
 const R=require(source('js/core.js'));require(source('js/login.js'));require(source('js/excel.js'));const E=global.Excel;
 const resources={rooms:{R:{name:'201호'}},groups:{G:{name:'1조'}},lectures:Object.fromEntries([1,2].flatMap(slot=>R.LECTURE_CATALOG[slot].map(v=>[v.id,{...v,time:R.lectureTime(slot)}]))),notice:'',eventTime:''};
 const people=Array.from({length:300},(_,i)=>({id:'t'+String(i+1).padStart(3,'0'),name:'가상참가자'+i,last4:String(i).padStart(4,'0'),department:(i%4+1)+'청년처',room:'R',group:'G',lecture:R.LECTURE_CATALOG[1][0].id,lecture2:R.LECTURE_CATALOG[2][0].id}));
 let state=await R.create({people,resources});const codes=new Map(people.map(p=>[p.id,R.code(state,p.id)]));
 const rows=()=>{const flat=E.flat(state.current),headers=Object.keys(flat[0]);return [headers,...flat.map(p=>headers.map(h=>p[h]))]};
 const linked=rs=>R.reconcileImport(state,E.convert(rs,E.guess(rs[0]),{current:state.current}));
 let rs=rows();rs.slice(1).forEach((row,i)=>row[0]='t'+String(300-i).padStart(3,'0'));let result=linked(rs);assert.equal(result.links.length,300);state=await R.advance(state,result.data);assert.equal(Object.keys(state.accounts).length,300);for(const p of people)assert.equal(R.code(state,p.id),codes.get(p.id));
 assert.equal(R.privateView(state.current,'t001').id,'t001');assert.equal(R.displayId(state.current.people[0]),'t300');
 rs=rows();assert.equal(rs[0].length,11);result=linked(rs);assert.equal(result.links.length,0);assert.equal(R.canon(result.data.people),R.canon(state.current.people));
 rs[1][0]='changed-again';result=linked(rs);state=await R.advance(state,result.data);assert.equal(R.code(state,'t001'),codes.get('t001'));assert.equal(E.flat(state.current)[0]['식별번호'],'changed-again');
 const duplicated=R.clone(state);duplicated.accounts.PREVIOUS={subject:R.participantSubject(people[0]),displayId:'old'};rs=rows();rs[1][0]='uncertain';assert.throws(()=>R.reconcileImport(duplicated,E.convert(rs,E.guess(rs[0]),{current:duplicated.current})),/기존 계정이 여러 개/);
 const conflict=R.clone(state);conflict.current.people[0].cohort='기존또래';rs=rows();rs[1][0]='another';rs[1][2]='다른또래';assert.throws(()=>R.reconcileImport(conflict,E.convert(rs,E.guess(rs[0]),{current:conflict.current})),/또래 또는 성별/);
 rs=rows();rs.push(['NEW','가상참가자0','','1청년처','','9999','','','',R.LECTURE_CATALOG[1][0].name,R.LECTURE_CATALOG[2][0].name]);result=linked(rs);assert(result.warnings.length);assert(result.data.people.find(p=>p.last4==='9999').id!=='t001');
 console.log('PASS 300 swapped IDs, stable accounts/codes/private IDs, 11-column round-trip, repeated renumber, ambiguous history, profile conflict and namesake warning');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>fs.rmSync(temp,{recursive:true,force:true}));

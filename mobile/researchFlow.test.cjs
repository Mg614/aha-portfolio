const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText,filename);
const {createSession,display,submit,record,finish}=require('./researchFlow.ts');
const {createMockReplyService}=require('./mockReplyService.ts');
for(const sequence of ['AB','BA']){
  test(sequence+' bilingual session with timeout and persistence', async()=>{
    let s=createSession('fictional',sequence,'en',100);
    s=submit(s,'pre1','  first answer  ','en',101);
    assert.equal(submit(s,'pre1','overwrite','en',102),s);
    assert.match(display(s,'en'),sequence==='AB'?/music/:/computers/);
    assert.match(display(s,'zh-CN'),sequence==='AB'?/音乐/:/电脑/);
    s=submit(s,'pre2','second answer','zh-CN',103);
    s=JSON.parse(JSON.stringify(s));
    const turn={id:'1',speaker:'user',content:'A fictional teaching turn.'};
    s=record(s,'dialogue','user',turn.content,'en',104);
    const reply=await createMockReplyService(0,true)(turn,[turn],new AbortController().signal,undefined,'en');
    s=record(s,'dialogue','alu',reply,'en',105);
    const limits={minimum:10,maximum:15};
    assert.equal(finish(s,'en',108,'natural',limits),s);
    assert.equal(finish(s,'en',113,'natural',limits).phase,'post1');
    const inFlight=finish({...s,draft:'unfinished',pending:true},'en',118,'limit',limits);
    assert.equal(inFlight.phase,'intervention');
    assert.equal(inFlight.minimumAt,113);
    for(const activity of ['typing','recording','transcribing','submitting']){
      assert.equal(finish(s,'en',118,'limit',limits,{[activity]:true}).phase,'intervention');
    }
    assert.equal(finish(s,'en',106,'debug',limits).reason,'debug');
    assert.equal(finish(s,'en',106,'withdraw',limits).phase,'withdrawn');
    const failed=record(s,'interruption','alu','network','en',107);
    assert.equal(finish(failed,'en',118,'limit',limits).reason,'interrupted');
    s=finish({...inFlight,pending:false},'en',119,'limit',limits);
    assert.equal(s.durationMs,16);
    assert.equal(s.posttestAt,119);
    assert.equal(finish(s,'en',120,'limit',limits),s);
    assert.ok(s.entries.some(e=>e.kind==='draft'&&e.content==='unfinished'));
    assert.match(display(s,'en'),/summarise/);
    s=submit(s,'post1','summary','en',5000);
    assert.match(display(s,'en'),sequence==='BA'?/music/:/computers/);
    s=submit(s,'post2','final','en',6000);
    assert.equal(s.phase,'complete');
    assert.equal(s.entries.filter(e=>e.kind==='answer').length,4);
    assert.equal(s.entries.find(e=>e.kind==='answer').content,'  first answer  ');
  });
}

for (const locale of ['en','zh-CN']) for (const sequence of ['AB','BA']) {
  test(locale+' '+sequence+' research transport with intercepted DeepSeek', async t=>{
    const {createChatServer}=await import('../server/chatServer.mjs');
    const {createDeepSeekProvider}=await import('../server/deepSeekProvider.mjs');
    const {createNetworkReplyService}=require('./networkReplyService.ts');
    const prompt=fs.readFileSync(require.resolve('../server/alu-system-prompt-v0.3.txt'),'utf8');
    const calls=[];
    const provider=createDeepSeekProvider({apiKey:'fictional',model:'deepseek-flash',promptVersion:'alu-v0.3',
      contextVersion:'contribution-context-v0.1',guardrailVersion:'contribution-guardrail-v0.1',requestLimit:2,
      fetchImpl:async(url,options)=>{
        calls.push(JSON.parse(options.body));
        return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:'Simulated.'}}]});
      }});
    const server=createChatServer({provider,log:()=>{}});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    t.after(()=>new Promise(resolve=>server.close(resolve)));
    let s=createSession('fictional',sequence,locale,10);
    const uncertain=locale==='en'?"I don't know":'不知道';
    s=submit(s,'pre1',uncertain,locale,11);
    s=submit(s,'pre2',uncertain,locale,12);
    const refs=s.entries.filter(e=>e.kind==='answer').map(e=>e.content);
    const network=createNetworkReplyService('http://127.0.0.1:'+server.address().port,undefined,refs);
    const history=[];
    async function send(content){
      const message={id:String(history.length+1),speaker:'user',content};
      history.push(message);
      s=record(s,'dialogue','user',content,locale,13);
      const reply=await network(message,history,new AbortController().signal,1,locale);
      history.push({id:String(history.length+1),speaker:'alu',content:reply});
      s=record(s,'dialogue','alu',reply,locale,14);
    }
    await send(uncertain);
    assert.equal(calls.length,0);
    await send(locale==='en'?'Rain increases both puddles and umbrella use. What can you infer?':'雨会增加水洼，也会增加雨伞使用。你能推断什么？');
    assert.equal(calls.length,1);
    const body=calls[0];
    assert.equal(body.model,'deepseek-flash');
    assert.equal(body.thinking.type,'disabled');
    assert.ok(body.messages[0].content.startsWith(prompt+'\n\n'));
    assert.match(body.messages[0].content,/candidateRefs/);
    assert.equal(body.messages.filter(m=>m.role==='system').length,1);
    assert.deepEqual(body.messages.slice(2).map(m=>m.content),history.slice(0,-1).map(m=>m.content));
    assert.ok(body.messages[1].content.includes(JSON.stringify(refs)));
    s=finish(s,locale,900012,'limit');
    s=submit(s,'post1','summary',locale,900013);
    s=submit(s,'post2','reason',locale,900014);
    assert.equal(s.phase,'complete');
    assert.deepEqual(s.entries.filter(e=>e.kind==='answer').map(e=>e.task),[sequence[0],sequence[0],sequence[1],sequence[1]]);
    assert.equal(calls.length,1);
  });
}

const { appendVoiceDraft, editVoiceDraft, emptyVoiceDraft, voiceDraftSource } = require('./voiceDraft.ts');
for(const sequence of ['AB','BA']) {
  for(const mode of ['text','voice','mixed']) {
    test(sequence+' '+mode+' confirmed research submissions',()=>{
      let state=createSession('fictional',sequence,'en',0);
      for(const phase of ['pre1','pre2','intervention','post1','post2']){
        let draft=mode==='voice'?emptyVoiceDraft:editVoiceDraft(emptyVoiceDraft,'My example');
        if(mode!=='text') draft=appendVoiceDraft(draft,'虚构');
        const source=voiceDraftSource(draft);
        assert.equal(source,mode);
        assert.equal(state.phase,phase);
        if(phase==='intervention'){
          state=record(state,'dialogue','user',draft.text,'zh-CN',3,source);
          for(const busy of ['recording','transcribing','typing','submitting'])
            assert.equal(finish(state,'en',1000000,'limit',undefined,{[busy]:true}).phase,phase);
          state=finish(state,'en',1000000,'limit');
        }else{
          state=submit(state,phase,draft.text,'zh-CN',1,source);
          assert.equal(submit(state,phase,'duplicate','en',2),state);
        }
      }
      assert.equal(state.phase,'complete');
      assert.equal(state.entries.filter(e=>e.kind==='answer').length,4);
      assert.ok(state.entries.filter(e=>e.speaker==='user').every(e=>e.inputSource===mode));
    });
  }
}

test('withdrawal preserves frozen answers and an independent test can start at home', () => {
  const first = createSession('fictional-first', 'AB', 'en', 10);
  const pre2 = submit(first, 'pre1', 'original answer', 'en', 20);
  const withdrawn = finish({...pre2, draft:'unsent'}, 'zh-CN', 30, 'withdraw');
  const restored = JSON.parse(JSON.stringify(withdrawn));
  assert.equal(restored.phase, 'withdrawn');
  assert.equal(restored.entries.find(row => row.kind === 'answer').content, 'original answer');
  assert.equal(restored.entries.find(row => row.kind === 'draft').content, 'unsent');
  assert.equal(submit(restored, 'pre2', 'overwrite', 'en', 40), restored);
  const next = createSession('fictional-second', 'BA', 'en', 50);
  assert.equal(next.phase, 'pre1');
  assert.notEqual(next.sessionId, restored.sessionId);
  assert.equal(next.entries.length, 1);
});

test('developer resume excludes terminal sessions and quick timing is isolated', () => {
  const {canResumeTest} = require('./researchTestConfig.ts');
  const {researchTiming, developmentTiming} = require('./researchConfiguration.ts');
  const session = createSession('fictional', 'BA', 'en', 0);
  assert.equal(canResumeTest(session), true);
  assert.equal(canResumeTest({...session,phase:'complete'}), false);
  assert.equal(canResumeTest({...session,phase:'withdrawn'}), false);
  assert.deepEqual([developmentTiming.minimum,developmentTiming.maximum],[60000,60000]);
  assert.deepEqual([researchTiming.minimum,researchTiming.maximum],[600000,900000]);
});

test('RC ends after sixty seconds only when the active exchange is safe', () => {
  const {developmentTiming} = require('./researchConfiguration.ts');
  let state = createSession('fictional-rc', 'BA', 'en', 0);
  state = submit(state, 'pre1', 'first', 'en', 1);
  state = submit(state, 'pre2', 'second', 'en', 2);
  const boundary = state.start + 60_000;
  assert.equal(finish(state, 'en', boundary - 1, 'limit', developmentTiming).phase, 'intervention');
  for (const activity of ['recording', 'transcribing', 'typing', 'submitting']) {
    assert.equal(finish(state, 'en', boundary, 'limit', developmentTiming, {[activity]:true}).phase, 'intervention');
  }
  assert.equal(finish({...state,pending:true}, 'en', boundary, 'limit', developmentTiming).phase, 'intervention');
  const after = finish(state, 'en', boundary, 'limit', developmentTiming);
  assert.equal(after.phase, 'post1');
  assert.equal(after.durationMs, 60_000);
  assert.equal(after.entries.filter(entry => entry.kind === 'answer').length, 2);
});

test('opening sends frozen pretest questions and source labels without any fabricated dialogue', async () => {
  const { createChatServer } = await import('../server/chatServer.mjs');
  const { createDeepSeekProvider } = await import('../server/deepSeekProvider.mjs');
  let upstream;
  const provider = createDeepSeekProvider({
    apiKey:'fixture',model:'deepseek-flash',promptVersion:'alu-v0.3',requestLimit:1,
    contextVersion:'contribution-context-v0.1',guardrailVersion:'contribution-guardrail-v0.1',
    fetchImpl:async (_, options)=>{
      upstream=JSON.parse(options.body);
      return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:'A grounded opening.'}}]});
    },
  });
  const server=createChatServer({provider,log:()=>{}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const pretest=[
      {part:'pre1',question:'What differs?',answer:'  Two variables move together.  '},
      {part:'pre2',question:'Does the survey support the advice?',answer:'I don’t know'},
    ];
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/chat',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({topic:'correlation-and-causation',locale:'en',history:[],research:{opening:true,pretest}}),
    });
    assert.equal(response.status,200);
    assert.equal(upstream.messages.length,2);
    assert.match(upstream.messages[0].content,/frozen_pretest_answer/);
    assert.match(upstream.messages[0].content,/uncertainty_only/);
    assert.ok(upstream.messages[1].content.endsWith(JSON.stringify(pretest)));
  } finally { await new Promise(resolve=>server.close(resolve)); }
});

test('experimental opening survives interruption without automatic repeat or premature posttest', () => {
  const {canStartInterventionOpening}=require('./researchFlow.ts');
  for(const sequence of ['AB','BA']){
    const start=createSession('fixture',sequence,'zh-CN',0);
    assert.equal(canStartInterventionOpening(start,false),false);
    let state=submit(submit(start,'pre1','解释一','zh-CN',1),'pre2','解释二','zh-CN',2);
    assert.equal(canStartInterventionOpening(state,false),true);
    state={...state,pending:true,kickoff:{key:state.sessionId+'-2',requestedAt:3}};
    assert.equal(canStartInterventionOpening(state,false),false);
    state={...record(state,'interruption','alu','reopened-with-pending-reply','zh-CN',4),pending:false};
    assert.equal(canStartInterventionOpening(state,false),false);
    assert.equal(canStartInterventionOpening(state,true),true);
    assert.equal(finish(state,'zh-CN',900100,'limit').phase,'intervention');
    const departed=finish(state,'zh-CN',900101,'withdraw');
    assert.equal(canStartInterventionOpening(departed,true),false);
    state={...record(state,'dialogue','alu','fixture reply','zh-CN',900102),
      kickoff:{...state.kickoff,deliveredAt:900102}};
    assert.equal(canStartInterventionOpening(state,true),false);
    assert.equal(finish(state,'zh-CN',900103,'limit').phase,'post1');
  }
});

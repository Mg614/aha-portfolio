import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDeepSeekProvider } from './deepSeekProvider.mjs';
import { createChatServer } from './chatServer.mjs';

const fixtures = JSON.parse(readFileSync(new URL('../docs/evaluation/research-continuity-fixtures.json', import.meta.url)));
const common = { apiKey:'local-spy', model:'deepseek-flash', continuityVersion:'research-continuity-v0.1',
  requestLimit:20, contextVersion:'contribution-context-v0.1', guardrailVersion:'contribution-guardrail-v0.1' };

for (const promptVersion of ['alu-v0.3','alu-v0.4']) {
  test(promptVersion+' serializes continuity, protects scope and reuses guardrail', async t => {
    const outbound = [];
    let reserve = 0;
    const provider = createDeepSeekProvider({...common,promptVersion,
      budget:{reserve:(_, amount)=>{ reserve+=amount; },finish:()=>{}},
      fetchImpl:async (_,options)=>{
        outbound.push(JSON.parse(options.body));
        return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:'Local fixture reply.'}}]});
      },
    });
    const server=createChatServer({provider,log:()=>{}});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    t.after(()=>new Promise(resolve=>server.close(resolve)));
    async function send(fixture, history, pretest, opening=false) {
      return fetch('http://127.0.0.1:'+server.address().port+'/api/chat',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
          topic:'correlation-and-causation',locale:fixture.locale,
          research:{opening,continuity:common.continuityVersion,pretest},
          history:history.map((message,sessionIndex)=>({...message,sessionIndex})),
          historyOrigin:{version:'mobile-session-v1',totalMessages:history.length},
          posttest:'RUBRIC_SENTINEL',
        }),
      });
    }
    for (const fixture of fixtures) {
      const questions=fixture.locale==='en'
        ? ['How do correlation and causation differ?', 'A survey links walking and sleep. Does that establish causation? Explain.']
        : ['相关与因果有什么区别？','一项调查发现步行和睡眠有关。这能确立因果吗？请解释。'];
      const pretest=fixture.answers.map((answer,index)=>({
        part:index?'pre2':'pre1',sourceId:index?'4':'2',question:questions[index],answer,score:'RUBRIC_SENTINEL',
      }));
      const r=await send(fixture,[],pretest,true);
      assert.equal(r.status,200,fixture.id);
      const opening=outbound.at(-1).messages;
      assert.deepEqual(opening.slice(1),pretest.flatMap(({question,answer})=>[
        {role:'assistant',content:question},{role:'user',content:answer},
      ]));
      assert.match(opening[0].content,/"currentUserMessageRef":null/);
      assert.doesNotMatch(JSON.stringify(opening),/RUBRIC_SENTINEL/);
      const history=[{speaker:'alu',sourceId:'6',content:(await r.json()).reply.content}];
      for(const turn of fixture.turns) {
        history.push({speaker:'user',sourceId:String(history.length+6),content:turn});
        const count=outbound.length;
        const response=await send(fixture,history,pretest);
        assert.equal(response.status,200);
        if(fixture.id==='RC-T05' && history.length<=4) assert.equal(outbound.length,count);
        if(fixture.id==='RC-T06') {
          assert.equal(outbound.length,count+1);
          assert.match(outbound.at(-1).messages[0].content,/"candidateRefs":\[1,3\]/);
        }
        history.push({speaker:'alu',sourceId:String(history.length+6),content:(await response.json()).reply.content});
      }
    }
    assert.equal((await send(fixtures[0],[],[],true)).status,400);
    t.diagnostic('simulated fixture sequence reserve USD '+(reserve/1e9)+' across '+outbound.length+' model paths');
  });
}
test('v0.4 requires explicit experimental opt-in', ()=>{
  assert.throws(()=>createDeepSeekProvider({...common,promptVersion:'alu-v0.4',continuityVersion:undefined}),/requires/);
});

test('window keeps pretest and latest input with remapped references, or fails closed', async () => {
  const {buildResearchMessages}=await import('./researchContinuity.mjs');
  const pretest=[
    {sourceId:'2',question:'Question A',answer:'Earlier contribution'},
    {sourceId:'4',question:'Question B',answer:'不知道'},
  ];
  const history=Array.from({length:16},(_,i)=>({
    sourceId:String(i+6),speaker:i%2?'user':'alu',content:'turn '+i+' '+ '字'.repeat(700),
  }));
  const assembled=buildResearchMessages({research:{pretest,opening:false},history,
    systemPrompt:'Fixture',contextLimit:9000,historyTruncated:false});
  assert.equal(assembled.messages[2].content,pretest[0].answer);
  assert.equal(assembled.messages.at(-1).content,history.at(-1).content);
  assert.ok(assembled.contributionContext.continuity.droppedInterventionCount>0);
  assert.equal(assembled.contributionContext.metadata.currentUserMessageRef,assembled.messages.length-2);
  assert.ok(assembled.contributionContext.metadata.candidateRefs.includes(1));
  assert.throws(()=>buildResearchMessages({research:{pretest,opening:true},history:[],
    systemPrompt:'Fixture',contextLimit:1,historyTruncated:false}), /provider_input_limit/);
});

test('provenance switch keeps raw dialogue and reindexes source roles after cropping',async()=>{
  const {buildResearchMessages,KNOWLEDGE_PROVENANCE_VERSION}=await import('./researchContinuity.mjs');
  const pretest=[
    {sourceId:'2',question:'Q1',answer:'  可能有关。  '},
    {sourceId:'4',question:'Q2',answer:'不知道'},
  ];
  const history=Array.from({length:10},(_,i)=>({sourceId:String(i+6),speaker:i%2?'user':'alu',
    content:i===9?'我改一下，可能是下雨。':i===7?'OK':'原文'.repeat(250)}));
  const args={research:{pretest,opening:false},history,systemPrompt:'Fixture',contextLimit:8000,historyTruncated:false};
  const off=buildResearchMessages(args);
  const on=buildResearchMessages({...args,provenanceVersion:KNOWLEDGE_PROVENANCE_VERSION});
  assert.equal(off.contributionContext.provenance,undefined);
  assert.deepEqual(on.messages.slice(1,5),off.messages.slice(1,5));
  assert.equal(on.messages[2].content,pretest[0].answer);
  assert.equal(on.messages.at(-1).content,history.at(-1).content);
  const {continuity,metadata,provenance}=on.contributionContext;
  assert.ok(continuity.droppedInterventionCount>0);
  assert.deepEqual(provenance.questionRefs,[0,2]);
  assert.ok(provenance.aluRefs.every(ref=>on.messages[ref+1].role==='assistant'));
  assert.deepEqual(provenance.participantRefs.at(-1),[metadata.currentUserMessageRef,'unassessed_candidate']);
  assert.ok(provenance.participantRefs.some(([,label])=>label==='acknowledgement_only'));
});

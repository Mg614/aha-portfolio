import assert from 'node:assert/strict';
import test from 'node:test';
import { createChatServer } from './chatServer.mjs';
import { createDeepSeekProvider } from './deepSeekProvider.mjs';
import { ANSWER_SEEKING_VERSION, classifyLearnerMessage } from './contributionContext.mjs';
import { RESEARCH_OPENING_PROTECTION } from './contributionGuardrail.mjs';

const base = {
  apiKey: 'fixture', promptVersion: 'alu-v0.4', continuityVersion: 'research-continuity-v0.1',
  contextVersion: 'contribution-context-v0.1', guardrailVersion: 'contribution-guardrail-v0.1', requestLimit: 20,
};

async function fixture(t, flags) {
  const upstream = [];
  const server = createChatServer({
    log: () => {},
    provider: createDeepSeekProvider({...base,...flags,fetchImpl:async (_, options) => {
      upstream.push(JSON.parse(options.body));
      return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:'Fixture model reply.'}}]});
    }}),
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  async function send({answers=['不知道','I don’t know'],opening=true,locale='zh-CN',history=[],complete=true}={}) {
    const pretest=answers.map((answer,index)=>({
      part:index?'pre2':'pre1',question:'Fixture question '+index,answer,sourceId:String(index*2+2),
    }));
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/chat',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        topic:'correlation-and-causation',locale,research:{opening,continuity:base.continuityVersion,pretest},
        history:history.map(([speaker,content],sessionIndex)=>({speaker,content,sessionIndex,sourceId:String(6+sessionIndex)})),
        historyOrigin:{version:'mobile-session-v1',totalMessages:history.length+(complete?0:2)},
      }),
    });
    return {status:response.status,...await response.json()};
  }
  return {send,upstream};
}

test('opening protection is opt-in, bilingual, and only protects explicit complete no-evidence openings',async t=>{
  const off=await fixture(t,{});
  assert.equal((await off.send()).reply.generatedBy,undefined);
  assert.equal(off.upstream.length,1);
  const on=await fixture(t,{openingProtection:RESEARCH_OPENING_PROTECTION});
  for(const locale of ['en','zh-CN']){
    const result=await on.send({locale});
    assert.equal(result.reply.generatedBy,'program');
    assert.match(result.reply.content,locale==='en'?/familiar/:/熟悉/);
  }
  assert.equal(on.upstream.length,0);
  assert.equal((await on.send({answers:['不知道']})).status,400);
  for(const answers of [['下雨','不知道'],['两个量可能同向变化','我不确定'],['I can explain both: one describes association and the other is a causal claim.','Unknown']]){
    assert.equal((await on.send({answers})).reply.generatedBy,undefined);
  }
  assert.equal((await on.send({complete:false})).reply.generatedBy,undefined);
  assert.equal(on.upstream.length,4);
});

test('pure-request classification is narrow and independently routable',async t=>{
  const flags={answerSeekingVersion:ANSWER_SEEKING_VERSION};
  const on=await fixture(t,flags);
  for(const text of ['请直接给我答案','请告诉我正确答案','Could you just tell me the answer?','Please explain the difference first','那你先说说你的理解']){
    assert.equal(classifyLearnerMessage(text,ANSWER_SEEKING_VERSION),'delegate_only',text);
    assert.equal((await on.send({opening:false,history:[['alu','Fixture opening.'],['user',text]]})).status,200);
  }
  assert.equal(classifyLearnerMessage('Sure.',ANSWER_SEEKING_VERSION),'acknowledgement_only');
  assert.equal(on.upstream.length,0);
  const off=await fixture(t,{});
  await off.send({opening:false,history:[['alu','Fixture opening.'],['user','请直接给我答案']]});
  assert.equal(off.upstream.length,1);
  await on.send({opening:false,complete:false,history:[['alu','Fixture opening.'],['user','请直接给我答案']]});
  await on.send({opening:false,answers:['下雨可能同时影响两者','不知道'],history:[['alu','Fixture opening.'],['user','你自己想想']]});
  await on.send({opening:false,history:[['alu','Fixture opening.'],['user','请直接给我答案，我猜是下雨。']]});
  await on.send({opening:false,history:[['alu','Fixture opening.'],['user','你怎么看？']]});
  await on.send({opening:false,history:[['alu','Fixture opening.'],['user','请直接给我答案'],['alu','这个我还没弄明白，先放一放吧。你想接着聊的时候，我们再继续。'],['user','下雨']]});
  assert.equal(on.upstream.length,5);
});

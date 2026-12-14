import type { InputSource } from './voiceDraft';
import en from './researchTasks.en.json';
import zh from './researchTasks.zh.json';
import type { Locale } from './locale';

import { researchTiming as timing, type ResearchActivity } from './researchConfiguration';
export type Phase = 'pre1'|'pre2'|'intervention'|'post1'|'post2'|'complete'|'withdrawn';
export type Entry = { generatedBy?:'program'; origin?:'intervention_start'; inputSource?:InputSource; id: string; phase: Phase; task: string|null; kind: 'answer'|'dialogue'|'script'|'draft'|'interruption'; speaker: 'user'|'alu'; content: string; locale: Locale; at: number };
export type Session = { kickoff?: {key:string; requestedAt:number; deliveredAt?:number}; participant: string; sessionId: string; sequence: 'AB'|'BA'; phase: Phase; entries: Entry[]; start: number|null; end: number|null; reason: string|null; minimumAt?: number; durationMs?: number; posttestAt?: number; interrupted?: boolean; spoken?:readonly boolean[]; pending: boolean; draft: string; model: string; prompt: string|null };
const scripts = {
  en: ['I have another question about a study on Earth.', 'Thank you for sharing your thoughts. I’d like to explore this topic a little further with you.', 'Thank you for teaching me today! I have two final questions for you.', 'Thank you for spending this time with me. I hope we’ll meet again on my journey.'],
  'zh-CN': ['我还想请教你一个关于地球上某项研究的问题。','谢谢你分享自己的想法。我还想和你一起进一步探索这个主题。','谢谢你今天教我这些！我还有最后两个问题想请教你。','谢谢你陪我度过这段时光。希望在接下来的旅程中，我们还能再次相遇。']
};
export function display(s: Session,l: Locale) {
  const q=l==='en'?en:zh;
  const task=(s.phase.startsWith('pre')?s.sequence[0]:s.sequence[1]) as 'A'|'B';
  switch(s.phase){
    case 'pre1': return q.introduction+'\n\n'+q.pretestPart1;
    case 'pre2': case 'post2': return q.scenarios[task];
    case 'intervention': return scripts[l][1];
    case 'post1': return scripts[l][2]+'\n\n'+q.posttestPart1;
    case 'withdrawn': return l==='en'?'You have left the study.':'你已退出研究。';
    case 'complete': return scripts[l][3];
  }
}
export function record(s:Session,kind:Entry['kind'],speaker:Entry['speaker'],content:string,locale:Locale,at:number,inputSource?:InputSource):Session {
  const task=s.phase.startsWith('pre')?s.sequence[0]:s.phase.startsWith('post')?s.sequence[1]:null;
  return {...s,entries:[...s.entries,{id:String(s.entries.length+1),phase:s.phase,task,kind,speaker,content,locale,at,...(inputSource && {inputSource})}]};
}
export function createSession(participant:string,sequence:Session['sequence'],l:Locale,at:number):Session {
  const s:Session={participant,sessionId:participant+'-'+at,sequence,phase:'pre1',entries:[],start:null,end:null,reason:null,pending:false,draft:'',model:'mock',prompt:null};
  return record(s,'script','alu',display(s,l),l,at);
}
const next = {pre1:'pre2',pre2:'intervention',post1:'post2',post2:'complete'} as const;
export function submit(s:Session,expected:Phase,content:string,l:Locale,at:number,inputSource:InputSource="text"){
  if(s.phase!==expected || s.phase==='withdrawn'||s.phase==='complete'||s.phase==='intervention'||!content.trim()) return s;
  const phase=next[s.phase];
  const updated={...record(s,'answer','user',content,l,at,inputSource),phase,spoken:[],draft:'',start:phase==='intervention'?at:s.start};
  return record(updated,'script','alu',display(updated,l),l,at);
}
export function finish(s:Session,l:Locale,at:number,reason:'natural'|'limit'|'debug'|'withdraw',limits:{minimum:number;maximum:number;quietPeriod?:number}=timing,activity:ResearchActivity={}){
  if(s.phase==='complete'||s.phase==='withdrawn')return s;
  if(s.phase!=='intervention'||s.start===null){
    if(reason!=='withdraw')return s;
    const saved=s.draft?record(s,'draft','user',s.draft,l,at):s;
    const ended:Session={...saved,phase:'withdrawn',end:at,reason,draft:'',spoken:[],pending:false};
    return record(ended,'script','alu',display(ended,l),l,at);
  }
  if(reason!=='withdraw' && s.kickoff && !s.kickoff.deliveredAt)return s;
  const elapsed=at-s.start;
  const minimumAt=elapsed>=limits.minimum?s.start+limits.minimum:undefined;
  const waiting=s.pending||Object.values(activity).some(Boolean);
  const lastActivity=s.entries.at(-1)?.at??s.start;
  const automatic=reason==='natural'||reason==='limit';
  if(automatic&&(waiting||elapsed<(reason==='natural'?limits.minimum:limits.maximum)
    || (reason==='natural'&&(!!s.draft||at-lastActivity<(limits.quietPeriod??0))))) {
    return minimumAt!==undefined&&s.minimumAt===undefined?{...s,minimumAt}:s;
  }
  if(reason==='debug'&&waiting) return s;
  const interrupted=s.entries.some(entry=>entry.phase==='intervention'&&entry.kind==='interruption');
  let updated=s;
  if(s.draft) updated=record(updated,'draft','user',s.draft,l,at);
  if(s.pending) updated=record(updated,'interruption','alu','pending-at-exit',l,at);
  const phase=reason==='withdraw'?'withdrawn':'post1';
  updated={...updated,phase,end:at,minimumAt,durationMs:elapsed,posttestAt:phase==='post1'?at:undefined,
    interrupted:interrupted||s.pending||reason==='withdraw',reason:automatic&&interrupted?'interrupted':reason,pending:false,draft:''};
  return record(updated,'script','alu',display(updated,l),l,at);
}

export function canStartInterventionOpening(session: Session, retry: boolean) {
  return session.phase === 'intervention' && !session.pending && !session.kickoff?.deliveredAt &&
    !session.entries.some(entry => entry.phase === 'intervention' &&
      (entry.kind === 'dialogue' || (!retry && entry.kind === 'interruption')));
}

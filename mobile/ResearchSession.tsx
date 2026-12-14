import { cloudBase, cloudExperience, cloudWeb, experienceFetch } from './cloudExperience';
import { testPrefix, type TestSelection } from './researchTestConfig';
import { useVoiceInput } from './useVoiceInput';
import { appendVoiceDraft, editVoiceDraft, voiceDraftSource, type VoiceDraft } from './voiceDraft';
import { developmentTiming, researchTiming } from './researchConfiguration';
import { ReplyError } from './conversation';
import { replyErrors, type ReplyErrorCode } from './locale';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect,useRef,useState } from 'react';
import { Alert, Animated,Keyboard,KeyboardAvoidingView,Platform,Pressable,Share,Text,View,useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Home } from './App';
import { Interaction } from './Interaction';
import { ChatComposer,useKeyboardVisible } from './HomeControls';
import { useLanguage } from './LanguagePreference';
import { useSceneTransition } from './sceneTransition';
import { useMotionAllowed } from './motion';
import { createNetworkReplyService } from './networkReplyService';
import { createMockReplyService } from './mockReplyService';
import { canStartInterventionOpening,createSession,display,finish,record,submit,type Session } from './researchFlow';
import type { SoundSettingsProps } from './SoundSettings';

const storagePrefix='aha-research-preview-v1/';
const mock=createMockReplyService(1000,true);
const continuity = cloudExperience || process.env.EXPO_PUBLIC_AHA_RESEARCH_CONTINUITY === 'research-continuity-v0.1'
  ? 'research-continuity-v0.1' : undefined;
const researchPrompt = continuity && (cloudExperience || process.env.EXPO_PUBLIC_AHA_RESEARCH_PROMPT === 'alu-v0.4') ? 'alu-v0.4' : 'alu-v0.3';
const useNetwork=cloudExperience || process.env.EXPO_PUBLIC_AHA_RESEARCH_PROVIDER==='deepseek';
const bubble={backgroundColor:'#fff8e9',color:'#243e46',padding:8,borderRadius:10,fontSize:12} as const;
export function ResearchSession({participant,sound,HomeScene,onMusicSuspended,test,onStartNew,openDiagnostics,beginImmediately}:{onStartNew?:()=>void;openDiagnostics?:()=>void;beginImmediately?:boolean;test?:TestSelection;onMusicSuspended:(value:boolean)=>void;participant:string;sound:SoundSettingsProps;HomeScene:typeof Home}){
  const {locale,t}=useLanguage();
  const [s,show]=useState<Session|null>(null);
  const current=useRef<Session|null>(null);
  const queue=useRef(Promise.resolve());
  const cohort=cloudExperience?'aha-web-experience-v1/':test?testPrefix:storagePrefix;
  const previewTiming=test?.quick?developmentTiming:researchTiming;
  const key=cohort+participant;
  const [error,setError]=useState<false | "storage" | ReplyErrorCode>(false);
  const [editing,edit]=useState<{phase:string;text:string}|null>(null);
  const [composer,heightChanged]=useState(64);
  const [entered,enter]=useState(!!beginImmediately);
  const [intro,playIntro]=useState(true);
  const motion=useMotionAllowed(), keyboard=useKeyboardVisible(), insets=useSafeAreaInsets();
  const size=useWindowDimensions();
  const scene=useSceneTransition(motion);
  const destination=s?.phase==='withdrawn'||(s?.phase==='pre1'&&!entered)?'home':'interaction';
  useEffect(()=>{
    if(s)scene.goTo(destination);
  },[destination,s?.phase]);

  const active=useRef(true);
  const request=useRef<AbortController|null>(null);
  function persist(state: Session) {
    return AsyncStorage.setItem(key,JSON.stringify(test?{selection:test,session:state}:state));
  }
  function change(fn:(previous:Session)=>Session){
    const op=queue.current.then(async()=>{
      const old=current.current;
      if(!old||!active.current)return;
      const updated=fn(old);
      if(updated===old)return;
      await persist(updated);
      current.current=updated;
      if(active.current){show(updated);setError(false);}
    });
    queue.current=op.catch(()=>setError("storage"));
    return op;
  }
  const liveDraft=useRef<{phase:string;value:VoiceDraft}|null>(null);
  function draftValue() {
    const saved=current.current;
    return liveDraft.current && liveDraft.current.phase===saved?.phase ? liveDraft.current.value :
      {text:saved?.draft??'',spoken:saved?.spoken??[]};
  }
  function updateDraft(value:VoiceDraft) {
    const phase=current.current?.phase;
    if(!phase)return;
    liveDraft.current={phase,value};
    edit({phase,text:value.text});
    void change(old=>old.phase===phase?{...old,draft:value.text,spoken:value.spoken}:old).catch(()=>{});
  }
  const voice=useVoiceInput({enabled:!!s && (s.phase!=='pre1'||entered) && !['complete','withdrawn'].includes(s.phase),
    blocked:!!s?.pending,onMusicSuspended,onTranscript:text=>updateDraft(appendVoiceDraft(draftValue(),text))});
  const busy=useRef(voice.isBusy);
  busy.current=()=>voice.isBusy() || (voice.phase==='review' && !!draftValue().text.trim());
  useEffect(()=>{
    active.current=true;
    let canceled=false;
    async function load(){
      const saved=await AsyncStorage.getItem(key);
      let state:Session;
      if(saved)state=test?JSON.parse(saved).session:JSON.parse(saved);
      else if(test)state=createSession(participant,test.sequence,locale,Date.now());
      else {
        const keys=(await AsyncStorage.getAllKeys()).filter(k=>k.startsWith(cohort)&&!k.slice(cohort.length).includes('/'));
        const others=await AsyncStorage.multiGet(keys);
        const difference=others.reduce((n,[,v])=>n+(JSON.parse(v!).sequence==='AB'?1:-1),0);
        state=createSession(participant,(difference===0?Math.random()<0.5:difference<0)?'AB':'BA',locale,Date.now());
      }
      if(state.pending)state={...record(state,'interruption','alu','reopened-with-pending-reply',locale,Date.now()),pending:false};
      if (!continuity || !canStartInterventionOpening(state,true)) state=finish(state,locale,Date.now(),'limit',previewTiming);
      if(canceled)return;
      await persist(state);
      if(!canceled){current.current=state;show(state);if(state.kickoff&&!state.kickoff.deliveredAt)setError("reply_failed");}
    }
    void load().catch(()=>setError("storage"));
    return ()=>{canceled=true;active.current=false;request.current?.abort();};
  },[key]);
  useEffect(()=>{
    if(s?.phase!=='intervention')return;
    const timer=setInterval(()=>{
      const at=Date.now();
      void change(old=>{
        if (continuity && canStartInterventionOpening(old,true)) return old;
        const reason=old.start!==null&&at-old.start>=previewTiming.maximum?'limit':'natural';
        return finish(old,locale,at,reason,previewTiming,{typing:keyboard,recording:busy.current()});
      }).catch(()=>{});
    },500);
    return ()=>clearInterval(timer);
  },[s?.phase,locale,keyboard]);
  const needsOpening = !!s && canStartInterventionOpening(s,false);
  useEffect(() => {
    if (needsOpening && !s?.pending) void send(false, true).catch(() => setError("storage"));
  }, [needsOpening, s?.pending]);
  if(!s)return <Text style={{marginTop:80}}>{error?(locale==='en'?'Could not open the saved session.':'无法读取已保存的会话。'):'…'}</Text>;
  const phase=s.phase,home=destination==='home',intervention=phase==='intervention',complete=phase==='complete'||phase==='withdrawn';
  const dialogue=s.entries.filter(e=>e.phase===phase && e.kind==='dialogue');
  const script = display(s, locale);
  const parts = script.split('\n\n');
  const bubbles = phase === 'post1' ? parts : [phase === 'pre1' ? parts[parts.length - 1] : script];
  const messages = [...bubbles.map((content, index) => ({
    id: 'script-' + phase + '-' + index, speaker: 'alu' as const, content,
  })), ...dialogue];
  async function send(retry=false, opening=false){
    const draft=editing?.phase===phase?editing.text:s!.draft;
    if((!retry&&!opening&&(!draft.trim()||needsOpening))||voice.isBusy())return;
    const source=voiceDraftSource(draftValue());
    if(!intervention){
      await change(old=>submit(old,phase,draft,locale,Date.now(),source));
      liveDraft.current=null;voice.resetReview();edit(null);Keyboard.dismiss();return;
    }
    let accepted=false;
    await change(old=>{
      const checked=old;
      if(checked.phase!=='intervention'||old.pending||(!opening&&continuity&&old.kickoff&&!old.kickoff.deliveredAt))return checked;
      if(opening) {
        if(!canStartInterventionOpening(old,retry))return old;
        accepted=true;
        return {...old,pending:true,model:useNetwork?'deepseek-flash':'mock',prompt:useNetwork?researchPrompt:null,
          ...(continuity && {kickoff:{key:old.sessionId+'-'+old.start,requestedAt:Date.now()}})};

      }
      if(retry){
        const last=old.entries.filter(e=>e.kind==='dialogue').at(-1);
        if(last?.speaker!=='user')return old;
        accepted=true;
        return {...old,pending:true};
      }
      if(old.draft!==draft)return old;
      accepted=true;
      return {...record(old,'dialogue','user',draft,locale,Date.now(),source),spoken:[],draft:'',pending:true,model:useNetwork?'deepseek-flash':'mock',prompt:useNetwork?researchPrompt:null};
    });
    if(!accepted||!active.current)return;
    if(!retry&&!opening){liveDraft.current=null;voice.resetReview();edit(null);}
    const history=current.current!.entries.filter(e=>e.kind==='dialogue').filter((e,i,turns)=>
      e.speaker==='alu'||i===turns.length-1||turns[i+1].speaker==='alu');
    const state=current.current!;
    const pretest=state.entries.flatMap(entry=>{
      const part=entry.phase;
      if(entry.kind!=='answer'||(part!=='pre1'&&part!=='pre2'))return [];
      const question=display({...state,phase:part},entry.locale);
      return [{part,question:part==='pre1'?question.split('\n\n').at(-1)!:question,answer:entry.content,sourceId:entry.id}];
    });
    // Only contiguous dialogue from the start establishes a complete history.
    const completeHistory=history.length===current.current!.entries.filter(e=>e.kind==='dialogue').length;
    const indexed=history.map((entry,i)=>({...entry,id:String(i+1),sourceId:entry.id}));
    let programOpening=false;
    const provider=useNetwork?createNetworkReplyService(cloudExperience?cloudBase:process.env.EXPO_PUBLIC_AHA_BACKEND_URL,undefined,undefined,{opening,pretest,continuity},()=>{programOpening=true;},cloudExperience?experienceFetch:undefined):mock;
    const controller=new AbortController();
    request.current=controller;
    let reply:string;
    try {
      reply=await provider(indexed[indexed.length-1],indexed,controller.signal,completeHistory&&!opening?1:undefined,locale);
    } catch (failure) {
      if(controller.signal.aborted)return;
      const code = failure instanceof ReplyError ? failure.code : "reply_failed";
      await change(old=>old.phase==='intervention'?{...record(old,'interruption','alu',code,locale,Date.now()),pending:false}:old);
      setError(code);return;
    }
    await change(old=>{
      const checked=old;
      if(controller.signal.aborted||checked.phase!=='intervention'||!checked.pending)return checked;
      const at=Date.now();
      const updated=record(checked,'dialogue','alu',reply,locale,at);
      if(opening && checked.kickoff) {
        updated.entries[updated.entries.length-1].origin='intervention_start';
        if(programOpening)updated.entries[updated.entries.length-1].generatedBy='program';
        updated.kickoff={...checked.kickoff,deliveredAt:at};
      }
      return {...updated,pending:false};
    });
  }
  const previewLimitReached = (__DEV__ || cloudExperience) && (
    error === 'provider_test_limit' || error === 'provider_budget_limit'
    || s.entries.some(entry => entry.phase === 'intervention' && entry.kind === 'interruption'
      && (entry.content === 'provider_test_limit' || entry.content === 'provider_budget_limit'))
  );
  const bottom=keyboard?8:Math.max(12,insets.bottom+6);
  function confirmExit() {
    if (cloudWeb) {
      if (window.confirm(locale==='en'?'Leave this experience?':'退出本次体验？')) {
        voice.cancel();
        request.current?.abort();
        void change(old=>finish(old,locale,Date.now(),'withdraw',previewTiming)).catch(()=>{});
      }
      return;
    }
    Alert.alert(locale==='en'?'Leave the study?':'退出研究？',undefined,[
      {text:locale==='en'?'Continue talking':'继续交流',style:'cancel'},
      {text:locale==='en'?'Leave study':'退出研究',style:'destructive',onPress:()=>{
        Alert.alert(locale==='en'?'Confirm withdrawal?':'确认退出研究？',undefined,[
          {text:locale==='en'?'Continue talking':'继续交流',style:'cancel'},
          {text:locale==='en'?'Confirm exit':'确认退出',style:'destructive',onPress:()=>{
            voice.cancel();
            request.current?.abort();
            void change(old=>finish(old,locale,Date.now(),'withdraw',previewTiming)).catch(()=>{});
          }},
        ]);
      }},
    ]);
  }
  function exportWebRecord() {
    const session = current.current;
    if (!session) return;
    const data = JSON.stringify({
      category: participant.startsWith('cloud-admin-') ? 'developer-test' : 'guest-experience', session,
    }, null, 2);
    if (!cloudWeb) {
      void Share.share({ title: 'Aha session JSON', message: data }).catch(() => setError('storage'));
      return;
    }
    const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'aha-experience.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <View style={{flex:1}}>
    {(home||scene.transitioning)&&<View pointerEvents={home?'auto':'none'} style={{position:'absolute',inset:0}}>
      <HomeScene sound={sound} researchGreeting={phase==='withdrawn'?undefined:display(s,locale).split('\n\n')[0]}
        playIntro={intro} motionAllowed={motion} finishIntro={()=>playIntro(false)} keyboardVisible={keyboard}
        progress={scene.progress} sceneActive={home} openDiagnostics={openDiagnostics}/>
    </View>}
    {(!home||scene.transitioning)&&<Animated.View pointerEvents={home?'none':'auto'} style={{
      position:'absolute',inset:0,opacity:scene.progress.interpolate({inputRange:[0,0.18,1],outputRange:[0,0,1]})
    }}>
      <Interaction onBack={phase==='complete'&&onStartNew?onStartNew:complete?undefined:confirmExit} key={phase}
        sound={sound} sceneActive={!home} motionAllowed={motion} visualState={s.pending?'thinking':'engaged'}
        messages={messages} replyError={null} onRetry={()=>{}} composerSpace={composer+bottom} motionRevision={0}/>
    </Animated.View>}
    {!home && !complete && !intervention && (
      <View pointerEvents="none" style={{position:'absolute', right:8, top:insets.top+65, width:size.width*0.28}}>
        <View accessible={false} style={{position:'absolute', left:-10, bottom:12, width:0, height:0,
          borderTopWidth:9, borderRightWidth:14, borderTopColor:'transparent', borderRightColor:'#f4efdf'}} />
        <Text style={[bubble,{borderRadius:16, backgroundColor:'#f4efdf', lineHeight:16}]}>
          {t.assessmentHint}
        </Text>
      </View>
    )}
    {home&&!scene.transitioning&&(phase!=='withdrawn'||onStartNew)&&<Pressable accessibilityRole="button" onPress={phase==='withdrawn'?onStartNew:()=>enter(true)} style={{position:'absolute',bottom:bottom+8,alignSelf:'center',paddingVertical:13,paddingHorizontal:26,borderRadius:24,backgroundColor:'#e9e4d5'}}><Text style={{color:'#243e46'}}>{locale==='en'?'Talk with Alu':'和阿路聊聊'}</Text></Pressable>}
    {cloudExperience && (phase==='complete'||phase==='withdrawn') && <Pressable accessibilityRole="button"
      onPress={exportWebRecord} style={{position:'absolute',left:16,bottom:bottom+62}}>
      <Text style={bubble}>{locale==='en'?'Export session JSON':'导出本次体验记录'}</Text>
    </Pressable>}
    {!home&&!complete&&<KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':'height'} pointerEvents="box-none" style={{position:'absolute',left:15,right:15,bottom:0}}>
      <View style={{marginBottom:bottom}} onLayout={e=>heightChanged(e.nativeEvent.layout.height)}>
      {error && <Text accessibilityRole="alert" style={bubble}>{error==='storage'
        ? (locale==='en'?'Could not save. Please try again.':'未能保存，请重试。')
        : (locale==='en'?'Your message was saved. ':'你的消息已保存。') + replyErrors[error][locale==='en'?0:1]}</Text>}
      {intervention && error && error!=='storage' && !previewLimitReached && <Pressable disabled={s.pending||voice.busy} onPress={()=>void send(true,!dialogue.length).catch(()=>setError("storage"))}>
        <Text style={bubble}>{t.retry}</Text>
      </Pressable>}
      <ChatComposer voice={voice.available?voice:undefined} voiceBlocked={s.pending||needsOpening} draft={editing?.phase===phase?editing.text:s.draft} waiting={s.pending} sendBlocked={needsOpening||!!(s.kickoff&&!s.kickoff.deliveredAt)||voice.busy||(intervention&&previewLimitReached)} placeholder={home?t.teach:t.teachMore} onSend={()=>void send().catch(()=>setError("storage"))} onDraftChange={draft=>{voice.clearNotice();updateDraft(editVoiceDraft(draftValue(),draft));}}/>
      </View></KeyboardAvoidingView>}
  </View>;
}

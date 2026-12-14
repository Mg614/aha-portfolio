import AsyncStorage from '@react-native-async-storage/async-storage';
import { useState, type ComponentProps } from 'react';
import { Alert, Animated, Modal, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { useMotionAllowed } from './motion';
import { useLanguage } from './LanguagePreference';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ResearchSession } from './ResearchSession';
import { canResumeTest, testPrefix, type TestRecord, type TestSelection } from './researchTestConfig';

export function ResearchDeveloper(props: Omit<ComponentProps<typeof ResearchSession>, 'test'>) {
  const real = process.env.EXPO_PUBLIC_AHA_RESEARCH_PROVIDER === 'deepseek';
  const [selection, select] = useState<TestSelection>();
  const [sequence, setSequence] = useState<TestSelection['sequence']>('AB');
  const [progress] = useState(() => new Animated.Value(0));
  const [beginImmediately, setBeginImmediately] = useState(false);
  const [intro, setIntro] = useState(true);
  const motion = useMotionAllowed();
  const {locale} = useLanguage();
  const [open, setOpen] = useState(false);
  const [records, setRecords] = useState<TestRecord[]>([]);
  const [legacy, setLegacy] = useState<unknown>();
  const insets = useSafeAreaInsets();

  async function inspect() {
    try {
      const keys = (await AsyncStorage.getAllKeys()).filter(key => key.startsWith(testPrefix));
      const values = await AsyncStorage.multiGet(keys);
      setRecords(values.flatMap(([, value]) => value ? [JSON.parse(value) as TestRecord] : []).reverse());
      const previous = await AsyncStorage.getItem('aha-research-preview-v1/fictional-integration02-01');
      setLegacy(previous ? JSON.parse(previous) : undefined);
    } catch {
      Alert.alert('无法读取本地测试记录');
    }
  }

  function choose(test: TestSelection) {
    setBeginImmediately(false);
    select(test);
    setOpen(false);
  }

  function newTest() {
    choose({ participant: 'fictional-' + Date.now() + '-' + Math.random().toString(36).slice(2), sequence, quick: true, real });
    setBeginImmediately(true);
  }

  function exportRecords() {
    void Share.share({ message: JSON.stringify({ records, legacy }, null, 2) }).catch(() => Alert.alert('无法分享测试记录'));
  }

  function openDiagnostics() { setOpen(true); void inspect(); }

  return <View style={{ flex: 1 }}>
    {selection ? <ResearchSession {...props} key={selection.participant} participant={selection.participant}
      test={selection} onStartNew={newTest} beginImmediately={beginImmediately} openDiagnostics={openDiagnostics} /> :
      <>
        <props.HomeScene sound={props.sound} playIntro={intro} motionAllowed={motion}
          finishIntro={()=>setIntro(false)} keyboardVisible={false} progress={progress} sceneActive openDiagnostics={openDiagnostics}/>
        <Pressable accessibilityRole="button" onPress={newTest} style={{
          position:'absolute',bottom:insets.bottom+20,alignSelf:'center',paddingVertical:13,
          paddingHorizontal:26,borderRadius:24,backgroundColor:'#e9e4d5',
        }}><Text style={{color:'#243e46'}}>{locale==='en'?'Talk with Alu':'和阿路聊聊'}</Text></Pressable>
      </>}
    <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
      <ScrollView contentContainerStyle={{ padding: 24, paddingTop: insets.top + 24, gap: 18 }}>
        <Text accessibilityRole="header">Research Developer Controls</Text>
        <Text onPress={() => setSequence(sequence === 'AB' ? 'BA' : 'AB')}>测试顺序 · {sequence === 'AB' ? 'A–B' : 'B–A'}（点按切换）</Text>
        {records.filter(row => canResumeTest(row.session) && !!row.selection.real === real).map(row => (
          <Text key={row.session.sessionId} accessibilityRole="button" onPress={() => choose(row.selection)}>
            恢复 {row.selection.sequence} · {row.session.phase} · {row.session.sessionId}
          </Text>
        ))}
        <Text accessibilityRole="button" onPress={exportRecords}>导出虚构研究记录 JSON（{records.length + Number(!!legacy)}）</Text>
        <Text accessibilityRole="button" onPress={() => setOpen(false)}>关闭</Text>
      </ScrollView>
    </Modal>
  </View>;
}

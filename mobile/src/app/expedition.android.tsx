import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { requireNativeViewManager } from 'expo-modules-core';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EXPEDITION_KEY } from '@/game/expedition/profile';
import { commitNativeSave, NATIVE_MESSAGE_LIMIT, NATIVE_SAVE_KEY, NATIVE_SESSION_KEY, parseSaveRequest, saveAcknowledgement } from '@/game/expedition/native-save-protocol';

const OfflineGame = requireNativeViewManager('MadgerOfflineGame');
const loadError = 'Your saved Expedition could not be loaded. Retry opening the game; no records have been changed.';
const backupError = 'The Expedition is saved in its local game storage, but the native backup could not be updated. Retry before continuing.';
// Survives a screen remount: an old view's pending write must finish before a
// new host reads its initial record or queues another native commit.
let nativeWrites = Promise.resolve();

type HostEvent = { nativeEvent: { message: string } };

export default function AndroidExpedition() {
  const router = useRouter(), insets = useSafeAreaInsets();
  const [initialStorage, setInitialStorage] = useState<string | null>(null);
  const [active, setActive] = useState(AppState.currentState === 'active');
  const [error, setError] = useState(''), [recovering, setRecovering] = useState(false);
  const [backRequest, setBackRequest] = useState(0);
  const [saveAcknowledgementJson, setSaveAcknowledgementJson] = useState('');
  const mounted = useRef(false), pending = useRef(nativeWrites);
  const backupFailed = useRef(false), latestBackup = useRef<string | null>(null);
  const hasError = useRef(false), retrying = useRef(false);
  const nativeSession = useRef(''), commitFailed = useRef(false);

  const showError = (message: string) => {
    hasError.current = true;
    if (mounted.current) setError(message);
  };

  const readInitial = useCallback(async () => {
    await nativeWrites;
    const [legacy, committed] = await Promise.all([AsyncStorage.getItem(EXPEDITION_KEY), AsyncStorage.getItem(NATIVE_SAVE_KEY)]);
    const session = `native-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const initial = JSON.stringify({ [EXPEDITION_KEY]: legacy, [NATIVE_SAVE_KEY]: committed, [NATIVE_SESSION_KEY]: session });
    if (initial.length > NATIVE_MESSAGE_LIMIT) throw Error('Saved game transfer exceeds its size limit');
    if (!mounted.current) return;
    nativeSession.current = session; commitFailed.current = false;
    setSaveAcknowledgementJson(''); setInitialStorage(initial);
  }, []);

  useEffect(() => {
    mounted.current = true;
    void readInitial().catch(() => {
      hasError.current = true;
      if (mounted.current) setError(loadError);
    });
    const subscription = AppState.addEventListener('change', state => setActive(state === 'active'));
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (hasError.current) return false;
      setBackRequest(value => value + 1);
      return true;
    });
    return () => { mounted.current = false; subscription.remove(); back.remove(); };
  }, [readInitial]);

  const retry = async () => {
    if (retrying.current) return;
    retrying.current = true;
    setRecovering(true);
    try {
      // The error screen has unmounted the WebView. Finish its existing writes
      // before retrying the newest backup, so an older save cannot win the race.
      await pending.current;
      if (backupFailed.current && latestBackup.current !== null) {
        const value = latestBackup.current;
        const retryWrite = nativeWrites.then(() => AsyncStorage.setItem(EXPEDITION_KEY, value));
        pending.current = nativeWrites = retryWrite.then(() => undefined, () => undefined);
        await retryWrite;
        backupFailed.current = false;
      }
      await readInitial();
      if (!mounted.current) return;
      hasError.current = false;
      setError('');
    } catch {
      showError(backupFailed.current ? backupError : loadError);
    } finally {
      retrying.current = false;
      if (mounted.current) setRecovering(false);
    }
  };

  const message = ({ nativeEvent }: HostEvent) => {
    if (!mounted.current) return;
    try {
      const payload = JSON.parse(nativeEvent.message);
      if (payload.type === 'exit') {
        void pending.current.then(() => {
          if (mounted.current && !backupFailed.current && !commitFailed.current && !hasError.current) router.replace('/legacy');
        });
        return;
      }
      if (payload.type === 'save-profile') {
        const request = parseSaveRequest(nativeEvent.message);
        if (request.hostSessionId !== nativeSession.current) return;
        pending.current = nativeWrites = nativeWrites.then(async () => {
          let ok = false;
          try { await commitNativeSave(AsyncStorage, request); ok = true; } catch { /* Deliver an exact negative ACK to the mounted game. */ }
          if (!mounted.current || nativeSession.current !== request.hostSessionId) return;
          commitFailed.current = !ok;
          setSaveAcknowledgementJson(JSON.stringify(saveAcknowledgement(request, ok)));
        });
        return;
      }
      if (payload.type === 'storage' && payload.key === EXPEDITION_KEY && typeof payload.value === 'string') {
        JSON.parse(payload.value);
        latestBackup.current = payload.value;
        pending.current = nativeWrites = nativeWrites.then(() => AsyncStorage.setItem(EXPEDITION_KEY, payload.value)).catch(() => {
          backupFailed.current = true;
          showError(backupError);
        });
      }
    } catch {
      showError('The offline game sent an invalid local save. Retry opening the game; your previous save is retained.');
    }
  };

  if (error) return <View style={styles.message}>
    <Text accessibilityLiveRegion="polite" style={styles.text}>{error}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="Retry offline Expedition" accessibilityState={{ disabled: recovering }} disabled={recovering} onPress={() => { void retry(); }} style={styles.action}>
      <Text style={styles.text}>{recovering ? 'Retrying…' : 'Retry offline Expedition'}</Text>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel="Return to classic games" onPress={() => { void pending.current.then(() => { if (mounted.current) router.replace('/legacy'); }); }} style={styles.action}>
      <Text style={styles.text}>Return to classic games</Text>
    </Pressable>
  </View>;
  if (initialStorage === null) return <View style={styles.message}><Text style={styles.text}>Opening the 3D Expedition…</Text></View>;
  return <View style={{ flex: 1, backgroundColor: '#071813', paddingTop: insets.top, paddingBottom: insets.bottom }}>
    <OfflineGame style={{ flex: 1 }} active={active} backRequest={backRequest} initialStorage={initialStorage} saveAcknowledgement={saveAcknowledgementJson} onMessage={message} onError={({ nativeEvent }: HostEvent) => showError(nativeEvent.message)} />
  </View>;
}

const styles = StyleSheet.create({
  message: { flex: 1, backgroundColor: '#071813', justifyContent: 'center', padding: 24 },
  text: { color: '#F9EED6', fontSize: 18 },
  action: { minHeight: 48, justifyContent: 'center', marginTop: 16 },
});

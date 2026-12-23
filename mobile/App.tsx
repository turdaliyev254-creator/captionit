import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { buildPhrases, resolveStyle } from '../shared/captions';
import { shiftForTrim, shiftPhrasesForTrim } from '../shared/overlays';
import { getStyle } from '../shared/styles';
import { DEFAULT_TRANSITION } from '../shared/transitions';
import {
  downloadInput, getMe, giveConsent, Job, loadToken, mediaUrl, renderJob, setToken, setUnauthorizedHandler, uploadScenes, uploadVideo, User, VideoItem,
  waitForJob,
} from './src/api';
import { Button, Loading } from './src/components';
import { useCaptionFonts } from './src/fonts';
import { AuthScreen } from './src/screens/AuthScreen';
import { ContactScreen } from './src/screens/ContactScreen';
import { EditorScreen, EditorSession } from './src/screens/EditorScreen';
import { EditProfileScreen } from './src/screens/EditProfileScreen';
import { HomeScreen, PickedVideo } from './src/screens/HomeScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { ResultScreen } from './src/screens/ResultScreen';
import { RecordScreen } from './src/screens/RecordScreen';
import { ScenesScreen } from './src/screens/ScenesScreen';
import { ScriptScreen } from './src/screens/ScriptScreen';
import { VideoScreen } from './src/screens/VideoScreen';
import { deleteProject, EMPTY_PROJECT, keepTake, loadProject, saveProject, Scene, SceneProject, takeUri } from './src/scenes/store';
import { colors } from './src/theme';
import { ConsentKind, ConsentModal } from './src/ui/ConsentModal';
import { GradientBackground } from './src/ui/GradientBackground';

type Step =
  | { name: 'home' }
  | { name: 'scenes' }
  | { name: 'script' }
  | { name: 'record'; id: string }
  | { name: 'uploading'; progress: number }
  | { name: 'assembling'; progress: number }
  | { name: 'transcribing' }
  | { name: 'editor' }
  | { name: 'rendering'; progress: number }
  | { name: 'result'; videoUrl: string }
  | { name: 'profile' }
  | { name: 'video'; video: VideoItem }
  | { name: 'contact'; back: Step }
  | { name: 'editProfile' }
  | { name: 'error'; message: string; back?: 'editor' | 'scenes' };

export default function App() {
  const [fontsLoaded] = useCaptionFonts();
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [step, setStep] = useState<Step>({ name: 'home' });
  const [videoUri, setVideoUri] = useState<string | null>(null);
  const [project, setProject] = useState<SceneProject>(EMPTY_PROJECT);
  const projectRef = useRef(project);
  const [sceneLanguage, setSceneLanguage] = useState('uz');
  const [job, setJob] = useState<Job | null>(null);
  const [session, setSession] = useState<EditorSession | null>(null);
  const [pendingRun, setPendingRun] = useState<{ kind: ConsentKind; run: () => void } | null>(null);

  // Restore the saved session on launch.
  useEffect(() => {
    setUnauthorizedHandler(() => signOut());
    (async () => {
      try {
        if (await loadToken()) setUser((await getMe()).user);
      } catch {
        await setToken(null);
      } finally {
        setAuthChecked(true);
      }
    })();
  }, []);

  // The scene project of the signed-in user, kept on the phone.
  const userId = user?.id;
  useEffect(() => {
    projectRef.current = userId ? loadProject(userId) : EMPTY_PROJECT;
    setProject(projectRef.current);
  }, [userId]);

  function updateProject(patch: (p: SceneProject) => Partial<SceneProject>) {
    if (!userId) return;
    const next = { ...projectRef.current, ...patch(projectRef.current) };
    projectRef.current = next;
    setProject(next);
    try {
      saveProject(userId, next);
    } catch (e: any) {
      Alert.alert('Telefonga saqlab bo‘lmadi', e?.message ?? String(e));
    }
  }
  const setScenes = (update: (scenes: Scene[]) => Scene[]) => updateProject((p) => ({ scenes: update(p.scenes) }));

  async function saveTake(id: string, uri: string, seconds: number) {
    if (!userId) return;
    const take = await keepTake(userId, uri, uri.endsWith('.mov') ? 'video/quicktime' : 'video/mp4', seconds);
    setScenes((list) => list.map((s) => (s.id === id ? { ...s, take } : s)));
    const next = nextToRecord(id);
    setStep(next ? { name: 'record', id: next.id } : { name: 'scenes' });
  }

  // The first scene after this one that still has to be recorded.
  const nextToRecord = (id: string) => {
    const { scenes } = projectRef.current;
    return scenes.slice(scenes.findIndex((s) => s.id === id) + 1).find((s) => s.text && !s.take);
  };

  async function signIn(token: string, u: User) {
    await setToken(token);
    setUser(u);
    setStep({ name: 'home' });
  }

  async function signOut() {
    await setToken(null);
    setUser(null);
    setJob(null);
    setSession(null);
    setStep({ name: 'home' });
  }

  // Ask once for permission to send audio to the AI transcription service, then go on.
  function withConsent(kind: ConsentKind, run: () => void) {
    if (kind === 'script' ? user?.scriptConsent : user?.aiConsent) run();
    else setPendingRun({ kind, run });
  }

  async function acceptConsent() {
    const pending = pendingRun;
    if (!pending) return;
    setPendingRun(null);
    try {
      setUser((await giveConsent(pending.kind)).user);
      pending.run();
    } catch (e: any) {
      Alert.alert('Xatolik', e?.message ?? String(e));
    }
  }

  const showUpload = (progress: number) => setStep((s) => (s.name === 'uploading' ? { name: 'uploading', progress } : s));

  function openEditor(done: Job, uri: string) {
    setVideoUri(uri);
    setJob(done);
    setSession({
      // Captions never run over from one scene into the next.
      phrases: done.scenes
        ? done.scenes.flatMap((scene, i, all) =>
            buildPhrases(done.words.filter((w) => (i === 0 || w.start >= scene.start) && (i === all.length - 1 || w.start < scene.end))),
          )
        : buildPhrases(done.words),
      styleId: 'liquid-glass',
      overrides: {},
      trim: { start: 0, end: done.duration ?? 0 },
      overlays: [],
      transition: DEFAULT_TRANSITION,
    });
    setStep({ name: 'editor' });
  }

  async function handlePicked(picked: PickedVideo, language: string) {
    setStep({ name: 'uploading', progress: 0 });
    try {
      const uploaded = await uploadVideo(picked.uri, picked.mimeType, language, showUpload);
      setStep({ name: 'transcribing' });
      openEditor(await waitForJob(uploaded.id, ['transcribing']), picked.uri);
    } catch (e: any) {
      setStep({ name: 'error', message: e?.message ?? String(e) });
    }
  }

  // "Video yasash": the server trims silence around each scene and joins them, then captions as usual.
  async function makeVideo() {
    if (!userId) return;
    const takes = project.scenes.flatMap((s) => (s.take ? [{ uri: takeUri(userId, s.take), mimeType: s.take.mimeType }] : []));
    setStep({ name: 'uploading', progress: 0 });
    try {
      const uploaded = await uploadScenes(takes, sceneLanguage, showUpload);
      setStep({ name: 'assembling', progress: 0 });
      const done = await waitForJob(uploaded.id, ['assembling', 'transcribing'], (j) =>
        setStep(j.status === 'assembling' ? { name: 'assembling', progress: j.progress ?? 0 } : { name: 'transcribing' }),
      );
      openEditor(done, await downloadInput(done.id));
    } catch (e: any) {
      setStep({ name: 'error', message: e?.message ?? String(e), back: 'scenes' });
    }
  }

  async function handleExport() {
    if (!job || !session) return;
    if (session.overlays.some((o) => !o.src)) {
      Alert.alert('Biroz kuting', "Qo'shilgan media hali serverga yuklanmoqda.");
      return;
    }
    setStep({ name: 'rendering', progress: 0 });
    try {
      const style = resolveStyle(getStyle(session.styleId), session.overrides);
      const { trim } = session;
      await renderJob(job.id, {
        style,
        trim,
        phrases: shiftPhrasesForTrim(session.phrases, trim),
        overlays: shiftForTrim(session.overlays, trim).map(({ uri, ...o }) => o),
        transition: session.transition ?? DEFAULT_TRANSITION,
      });
      const done = await waitForJob(job.id, ['rendering'], (j) => setStep({ name: 'rendering', progress: j.progress ?? 0 }));
      setStep({ name: 'result', videoUrl: mediaUrl(`${done.videoUrl}?t=${Date.now()}`) });
    } catch (e: any) {
      setStep({ name: 'error', message: e?.message ?? String(e), back: 'editor' });
    }
  }

  const reset = () => {
    setJob(null);
    setSession(null);
    setStep({ name: 'home' });
  };

  const recordIndex = step.name === 'record' ? project.scenes.findIndex((s) => s.id === step.id) : -1;

  const ready = fontsLoaded && authChecked;
  const intensity = !user || step.name === 'home' ? 1 : step.name === 'editor' || step.name === 'result' || step.name === 'video' ? 0.35 : 0.6;

  return (
    <SafeAreaProvider>
      <View style={styles.root}>
        {/* Gradient backdrop; dimmer in the editor/result so the video stays the focus. */}
        <GradientBackground intensity={intensity} />
        <SafeAreaView style={styles.safe}>
          <StatusBar style="light" />
          {!ready && <ActivityIndicator color="#fff" style={{ flex: 1 }} />}
          {ready && !user && <AuthScreen onSignedIn={signIn} />}
          {ready && user && (
            <>
              {step.name === 'home' && (
                <HomeScreen
                  user={user}
                  onPicked={(p, l) => withConsent('audio', () => handlePicked(p, l))}
                  onScenes={(l) => {
                    setSceneLanguage(l);
                    setStep({ name: 'scenes' });
                  }}
                  onProfile={() => setStep({ name: 'profile' })}
                />
              )}
              {step.name === 'scenes' && (
                <ScenesScreen
                  userId={user.id}
                  scenes={project.scenes}
                  setScenes={setScenes}
                  onScript={() => setStep({ name: 'script' })}
                  onRecord={(id) => setStep({ name: 'record', id })}
                  onMake={() => withConsent('audio', makeVideo)}
                  onBack={() => setStep({ name: 'home' })}
                />
              )}
              {step.name === 'script' && (
                <ScriptScreen
                  project={project}
                  onScript={(script) => updateProject(() => ({ script }))}
                  onSplit={(scenes) => {
                    updateProject(() => ({ scenes }));
                    setStep({ name: 'scenes' });
                  }}
                  withScriptConsent={(run) => withConsent('script', run)}
                  onBack={() => setStep({ name: 'scenes' })}
                />
              )}
              {step.name === 'record' && recordIndex >= 0 && (
                <RecordScreen
                  key={step.id}
                  title={`${recordIndex + 1}-sahna / ${project.scenes.length}`}
                  text={project.scenes[recordIndex].text ?? ''}
                  hasNext={!!nextToRecord(step.id)}
                  speed={project.speed}
                  onSpeed={(speed) => updateProject(() => ({ speed }))}
                  onSave={(uri, seconds) => saveTake(step.id, uri, seconds)}
                  onBack={() => setStep({ name: 'scenes' })}
                />
              )}
              {step.name === 'uploading' && <Loading title="Video yuklanmoqda…" subtitle={`${Math.round(step.progress * 100)}%`} />}
              {step.name === 'assembling' && (
                <Loading title="Sahnalar birlashtirilmoqda…" subtitle={`Jimliklar kesilyapti · ${Math.round(step.progress * 100)}%`} />
              )}
              {step.name === 'transcribing' && (
                <Loading title="Nutq matnga aylantirilmoqda…" subtitle="Video uzunligiga qarab bir necha soniya ketadi" />
              )}
              {step.name === 'editor' && job && videoUri && session && (
                <EditorScreen job={job} videoUri={videoUri} session={session} setSession={setSession} onExport={handleExport} onBack={job.scenes ? () => setStep({ name: 'scenes' }) : reset} />
              )}
              {step.name === 'rendering' && <Loading title="Video tayyorlanmoqda…" subtitle={`${Math.round(step.progress * 100)}%`} />}
              {step.name === 'result' && (
                <ResultScreen
                  videoUrl={step.videoUrl}
                  onEditAgain={() => setStep({ name: 'editor' })}
                  onNew={() => {
                    if (job?.scenes) updateProject(() => ({ script: '', scenes: [] }));
                    reset();
                  }}
                  onProfile={() => setStep({ name: 'profile' })}
                />
              )}
              {step.name === 'profile' && (
                <ProfileScreen
                  user={user}
                  onBack={() => setStep({ name: 'home' })}
                  onOpenVideo={(v) => setStep({ name: 'video', video: v })}
                  onContact={() => setStep({ name: 'contact', back: { name: 'profile' } })}
                  onEdit={() => setStep({ name: 'editProfile' })}
                  onUserChange={setUser}
                  onSignOut={signOut}
                  onDeleted={() => {
                    deleteProject(user.id);
                    signOut();
                  }}
                  onNewVideo={reset}
                />
              )}
              {step.name === 'video' && (
                <VideoScreen
                  video={step.video}
                  onBack={() => setStep({ name: 'profile' })}
                  onDeleted={() => setStep({ name: 'profile' })}
                  onNew={reset}
                />
              )}
              {step.name === 'contact' && <ContactScreen onBack={() => setStep(step.back)} />}
              {step.name === 'editProfile' && (
                <EditProfileScreen user={user} onBack={() => setStep({ name: 'profile' })} onUserChange={setUser} />
              )}
              {step.name === 'error' && (
                <View style={styles.error}>
                  <Text style={styles.errorTitle}>Xatolik</Text>
                  <Text style={styles.errorText}>{step.message}</Text>
                  {step.back === 'editor' && <Button title="Muharrirga qaytish" onPress={() => setStep({ name: 'editor' })} />}
                  {step.back === 'scenes' && <Button title="Sahnalarga qaytish" onPress={() => setStep({ name: 'scenes' })} />}
                  <Button title="Bosh sahifa" variant="secondary" onPress={reset} />
                </View>
              )}
              <ConsentModal kind={pendingRun?.kind ?? null} onAccept={acceptConsent} onCancel={() => setPendingRun(null)} />
            </>
          )}
        </SafeAreaView>
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  safe: { flex: 1 },
  error: { flex: 1, justifyContent: 'center', padding: 24, gap: 16 },
  errorTitle: { color: colors.danger, fontSize: 22, fontWeight: '800' },
  errorText: { color: colors.muted, fontSize: 15 },
});

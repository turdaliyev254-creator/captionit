import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { resolveStyle } from '../shared/captions';
import { itemsToEdit, phrasesToEdit, placeClips } from '../shared/edit';
import { getStyle } from '../shared/styles';
import { getTemplate, TEMPLATES } from '../shared/templates';
import { DEFAULT_TRANSITION } from '../shared/transitions';
import {
  downloadInput, getMe, giveConsent, Job, loadToken, mediaUrl, renderJob, setToken, setUnauthorizedHandler, uploadScenes, uploadVideo, User, VideoItem,
  waitForJob,
} from './src/api';
import { Button, Loading } from './src/components';
import { autoClips, captionsFor } from './src/editor/montage';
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
import { editScript } from './src/scenes/script';
import { deleteAllProjects, deleteProject, isRecordable, keepTake, listProjects, newProject, newSceneId, saveProject, Scene, SceneProject, takeUri } from './src/scenes/store';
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
  const [project, setProject] = useState<SceneProject>(() => newProject());
  const projectRef = useRef(project);
  const [scenesFrom, setScenesFrom] = useState<Step>({ name: 'home' }); // where "back" leads
  const [job, setJob] = useState<Job | null>(null);
  const [session, setSession] = useState<EditorSession | null>(null);
  const [pendingRun, setPendingRun] = useState<{ kind: ConsentKind; run: () => void; decline?: () => void } | null>(null);
  const [templateId, setTemplateId] = useState(TEMPLATES[0].id);
  const montageAsked = useRef(false); // "no" to the AI montage holds until the app is restarted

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

  // Scene projects of the signed-in user are kept on the phone; the last one is opened.
  const userId = user?.id;
  useEffect(() => {
    openProject((userId && listProjects(userId)[0]) || newProject());
  }, [userId]);

  function openProject(p: SceneProject) {
    projectRef.current = p;
    setProject(p);
  }

  function updateProject(patch: (p: SceneProject) => Partial<SceneProject>) {
    if (!userId) return;
    const before = projectRef.current;
    const next = { ...before, ...patch(before), updatedAt: Date.now() };
    openProject(next);
    try {
      saveProject(userId, before, next);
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
    return scenes.slice(scenes.findIndex((s) => s.id === id) + 1).find((s) => isRecordable(s) && !s.take);
  };

  // Adds a scene (id null) or changes the text of one. The text is optional.
  function editScene(id: string | null, text: string) {
    updateProject((p) => {
      const before = p.scenes.find((s) => s.id === id)?.text ?? '';
      const value = text || undefined;
      return {
        script: editScript(p.script, before, text),
        scenes: id
          ? p.scenes.map((s) => (s.id === id ? { ...s, text: value, manual: true } : s))
          : [...p.scenes, { id: newSceneId(), text: value, manual: true }],
      };
    });
  }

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

  // The transcription needs its permission; the AI montage is optional and the video is made without it too.
  function withMontage(run: () => void) {
    withConsent('audio', () => {
      if (user?.montageConsent || montageAsked.current || getTemplate(templateId).pace === 'off') return run();
      montageAsked.current = true;
      setPendingRun({ kind: 'montage', run, decline: run });
    });
  }

  async function acceptConsent() {
    const pending = pendingRun;
    if (!pending) return;
    setPendingRun(null);
    try {
      setUser((await giveConsent(pending.kind)).user);
      pending.run();
    } catch (e: any) {
      if (pending.decline) return pending.decline(); // optional, so never in the way of the video
      Alert.alert('Xatolik', e?.message ?? String(e));
    }
  }

  const showUpload = (progress: number) => setStep((s) => (s.name === 'uploading' ? { name: 'uploading', progress } : s));

  function openEditor(done: Job, uri: string) {
    setVideoUri(uri);
    setJob(done);
    const t = getTemplate(templateId);
    const clips = autoClips(done, t.pace, t);
    setSession({
      phrases: captionsFor(done, clips),
      clips,
      pace: t.pace,
      templateId: t.id,
      effects: { intro: t.intro, outro: t.outro },
      styleId: t.styleId,
      overrides: {},
      overlays: [],
      music: null,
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
      const uploaded = await uploadScenes(takes, project.language, showUpload);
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
    if (session.overlays.some((o) => !o.src) || (session.music && !session.music.src)) {
      Alert.alert('Biroz kuting', "Qo'shilgan media hali serverga yuklanmoqda.");
      return;
    }
    setStep({ name: 'rendering', progress: 0 });
    try {
      const style = resolveStyle(getStyle(session.styleId), session.overrides);
      const placed = placeClips(session.clips, job.fps);
      await renderJob(job.id, {
        style,
        clips: session.clips,
        effects: session.effects,
        phrases: phrasesToEdit(session.phrases, placed),
        overlays: itemsToEdit(session.overlays, placed).map(({ uri, ...o }) => o),
        music: session.music && { name: session.music.name, src: session.music.src, volume: session.music.volume, start: session.music.start },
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
                  templateId={templateId}
                  onTemplate={setTemplateId}
                  onPicked={(p, l) => withMontage(() => handlePicked(p, l))}
                  onScenes={(l) => {
                    if (l !== projectRef.current.language) updateProject(() => ({ language: l }));
                    setScenesFrom({ name: 'home' });
                    setStep({ name: 'scenes' });
                  }}
                  onProfile={() => setStep({ name: 'profile' })}
                />
              )}
              {step.name === 'scenes' && (
                <ScenesScreen
                  key={project.id}
                  userId={user.id}
                  scenes={project.scenes}
                  setScenes={setScenes}
                  onEditText={editScene}
                  onScript={() => setStep({ name: 'script' })}
                  onRecord={(id) => setStep({ name: 'record', id })}
                  onMake={() => withMontage(makeVideo)}
                  onNew={() => openProject(newProject(project.language))}
                  onBack={() => setStep(scenesFrom)}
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
                <Loading title="Sahnalar birlashtirilmoqda…" subtitle={`${Math.round(step.progress * 100)}%`} />
              )}
              {step.name === 'transcribing' && (
                <Loading title="Montaj qilinmoqda…" subtitle="Nutq matnga aylanyapti, pauza va takrorlar topilyapti" />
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
                    if (job?.scenes) openProject(newProject(project.language)); // the finished one stays in the profile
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
                  onOpenProject={(p) => {
                    openProject(p);
                    setScenesFrom({ name: 'profile' });
                    setStep({ name: 'scenes' });
                  }}
                  onDeleteProject={(p) => {
                    deleteProject(user.id, p);
                    if (p.id === projectRef.current.id) openProject(newProject(p.language));
                  }}
                  onContact={() => setStep({ name: 'contact', back: { name: 'profile' } })}
                  onEdit={() => setStep({ name: 'editProfile' })}
                  onUserChange={setUser}
                  onSignOut={signOut}
                  onDeleted={() => {
                    deleteAllProjects(user.id);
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
              <ConsentModal kind={pendingRun?.kind ?? null} onAccept={acceptConsent} onCancel={() => {
                setPendingRun(null);
                pendingRun?.decline?.();
              }} />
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

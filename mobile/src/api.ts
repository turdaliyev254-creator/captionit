import Constants from 'expo-constants';
import { File, Paths, UploadType } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import type { CaptionStyle, Phrase, Word } from '../../shared/captions';
import type { Analysis, Clip } from '../../shared/edit';
import type { EdgeEffects } from '../../shared/effects';
import type { Music } from '../../shared/music';
import type { Overlay } from '../../shared/overlays';
import type { TransitionSettings } from '../../shared/transitions';

export type JobStatus = 'uploading' | 'assembling' | 'transcribing' | 'transcribed' | 'rendering' | 'done' | 'error';
export type Job = {
  id: string;
  status: JobStatus;
  words: Word[];
  width?: number;
  height?: number;
  fps?: number;
  duration?: number;
  text?: string;
  title?: string;
  language?: string; // requested: auto / uz / ru / en
  detectedLanguage?: string;
  progress?: number;
  videoUrl?: string;
  scenes?: { start: number; end: number }[]; // set when the video was joined from scenes
  analysis?: Omit<Analysis, 'scenes'> & { ai?: boolean }; // for the automatic montage
  error?: string | null;
};
export type User = {
  id: string;
  phone: string | null;
  email: string | null;
  name: string | null;
  aiConsent: boolean; // audio -> ElevenLabs
  scriptConsent: boolean; // script text -> OpenAI
  montageConsent?: boolean; // recognised speech -> OpenAI
  createdAt: number;
  avatarUrl: string | null;
  providers: { phone: boolean; google: boolean; apple: boolean };
};
export type VideoItem = { id: string; title: string; duration: number; createdAt: number; width: number; height: number; videoUrl: string; thumbUrl: string };

const PRODUCTION_API = 'https://backend-production-fc51.up.railway.app';

// Production server by default. EXPO_PUBLIC_API_URL=local uses a backend running next to the
// Expo dev server (port 4000); any other value is used as the URL itself.
function resolveBaseUrl() {
  const env = process.env.EXPO_PUBLIC_API_URL;
  if (env === 'local') {
    const host = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
    return `http://${host}:4000`;
  }
  return env || PRODUCTION_API;
}

export const API_URL = resolveBaseUrl();

// ---------- session token ----------

const TOKEN_KEY = 'captionit.token';
let token: string | null = null;
let onUnauthorized: (() => void) | null = null;

export async function loadToken() {
  token = await SecureStore.getItemAsync(TOKEN_KEY);
  return token;
}
export async function setToken(value: string | null) {
  token = value;
  if (value) await SecureStore.setItemAsync(TOKEN_KEY, value);
  else await SecureStore.deleteItemAsync(TOKEN_KEY);
}
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn);

const authHeaders = (): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {});

// Media URLs for players/images, which can't send headers.
export const mediaUrl = (path: string) => `${API_URL}${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(token ?? '')}`;

export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(API_URL + path, { ...init, headers: { ...authHeaders(), ...(init.headers as Record<string, string>) } });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401 && token) onUnauthorized?.();
  if (!res.ok) throw new ApiError(body.error || `HTTP ${res.status}`, res.status, body.code);
  return body as T;
}

const json = (method: string, data?: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: data === undefined ? undefined : JSON.stringify(data),
});

// ---------- auth & profile ----------

type Session = { token: string; user: User };

export const startOtp = (phone: string) => request<{ phone: string; devCode?: string }>('/auth/otp/start', json('POST', { phone }));
export const verifyOtp = (phone: string, code: string) => request<Session>('/auth/otp/verify', json('POST', { phone, code }));
export const signInApple = (identityToken: string, fullName?: string) => request<Session>('/auth/apple', json('POST', { identityToken, fullName }));
export const signInGoogle = (idToken: string) => request<Session>('/auth/google', json('POST', { idToken }));

export const getMe = () => request<{ user: User; videos: number }>('/me');
export const updateName = (name: string) => request<{ user: User }>('/me', json('PATCH', { name }));
export const updateProfile = (data: { name?: string; email?: string }) => request<{ user: User }>('/me', json('PATCH', data));
export const startPhoneChange = (phone: string) => request<{ phone: string; devCode?: string }>('/me/phone/start', json('POST', { phone }));
export const verifyPhoneChange = (phone: string, code: string) => request<{ user: User }>('/me/phone/verify', json('POST', { phone, code }));
export const removeAvatar = () => request<{ user: User }>('/me/avatar', json('DELETE'));
export async function uploadAvatar(uri: string, mimeType?: string): Promise<User> {
  return (await upload('/me/avatar', uri, 'file', mimeType ?? 'image/jpeg')).user;
}
export const giveConsent = (kind: 'audio' | 'script' | 'montage') => request<{ user: User }>('/me/consent', json('POST', { kind }));
export const splitScriptWithAi = async (text: string) => (await request<{ scenes: string[] }>('/script/split', json('POST', { text }))).scenes;
export const deleteAccount = () => request<{ ok: true }>('/me', json('DELETE'));
export const listVideos = () => request<{ videos: VideoItem[] }>('/me/videos');
export const deleteVideo = (id: string) => request<{ ok: true }>(`/jobs/${id}`, json('DELETE'));

// ---------- jobs ----------

async function upload(path: string, uri: string, fieldName: string, mimeType: string, parameters?: Record<string, string>, onProgress?: (f: number) => void) {
  const res = await new File(uri).upload(API_URL + path, {
    uploadType: UploadType.MULTIPART,
    fieldName,
    mimeType,
    parameters,
    headers: authHeaders(),
    onProgress: ({ bytesSent, totalBytes }) => totalBytes > 0 && onProgress?.(bytesSent / totalBytes),
  });
  let body: any = {};
  try {
    body = JSON.parse(res.body || '{}');
  } catch {}
  if (res.status === 401 && token) onUnauthorized?.();
  if (res.status < 200 || res.status >= 300) throw new ApiError(body.error || `Server xatosi (HTTP ${res.status})`, res.status, body.code);
  return body;
}

// Native multipart upload streams the file from disk instead of loading it into JS memory.
export function uploadVideo(uri: string, mimeType: string | undefined, language: string, onProgress?: (fraction: number) => void): Promise<Job> {
  return upload('/jobs', uri, 'video', mimeType ?? 'video/mp4', { language, montage: '1' }, onProgress);
}

// Scenes are uploaded one by one to an empty job, then the server trims and joins them in the given order.
export async function uploadScenes(
  scenes: { uri: string; mimeType?: string }[], language: string, onProgress?: (fraction: number) => void,
): Promise<Job> {
  const job = await request<Job>('/jobs/scenes', json('POST', { language }));
  try {
    const takes: string[] = [];
    for (const [i, scene] of scenes.entries()) {
      const { takeId } = await upload(`/jobs/${job.id}/takes`, scene.uri, 'video', scene.mimeType ?? 'video/mp4', undefined, (f) =>
        onProgress?.((i + f) / scenes.length),
      );
      takes.push(takeId);
    }
    return await request<Job>(`/jobs/${job.id}/assemble`, json('POST', { takes, montage: true }));
  } catch (e) {
    deleteVideo(job.id).catch(() => {}); // the scenes are still on the phone; don't leave a half upload behind
    throw e;
  }
}

// Local copy of a joined video, so the editor plays and seeks without the network.
export async function downloadInput(id: string): Promise<string> {
  try {
    const file = await File.downloadFileAsync(`${API_URL}/jobs/${id}/input`, new File(Paths.cache, `scenes-${id}.mp4`), {
      headers: authHeaders(),
      idempotent: true,
    });
    return file.uri;
  } catch {
    return mediaUrl(`/jobs/${id}/input`);
  }
}

// Uploads an image/clip used as an overlay; returns its backend path.
export async function uploadAsset(jobId: string, uri: string, mimeType?: string): Promise<string> {
  const body = await upload(`/jobs/${jobId}/assets`, uri, 'file', mimeType ?? 'application/octet-stream');
  if (!body.src) throw new ApiError('Media yuklanmadi', 500);
  return body.src;
}

// ---------- music library ----------

export type Track = { id: string; title: string; artist: string; length: number; image: string | null };
export const getMusicCollections = () => request<{ collections: { id: string; name: string }[] }>('/music').then((r) => r.collections);
export const getTracks = (by: { collection: string } | { term: string }) => {
  const [key, value] = Object.entries(by)[0];
  return request<{ tracks: Track[] }>(`/music/tracks?${key}=${encodeURIComponent(value)}`).then((r) => r.tracks);
};
export const previewTrack = (id: string) => request<{ url: string }>(`/music/tracks/${id}/preview`).then((r) => r.url);
// Puts the song on the server next to the video; start is its best part, seconds.
export const addTrack = (jobId: string, trackId: string) => request<{ src: string; start: number }>(`/jobs/${jobId}/music`, json('POST', { trackId }));

export const getJob = (id: string) => request<Job>(`/jobs/${id}`);

// phrases/overlays must already be on the finished video's timeline (see shared/edit); clips are in source time.
export function renderJob(
  id: string,
  opts: { phrases: Phrase[]; style: CaptionStyle; clips: Clip[]; effects: EdgeEffects; overlays: Overlay[]; music: Omit<Music, 'uri'> | null; transition: TransitionSettings },
) {
  return request<Job>(`/jobs/${id}/render`, json('POST', opts));
}

// Polls until the job leaves the given in-progress statuses.
export async function waitForJob(id: string, whileStatus: JobStatus[], onUpdate?: (job: Job) => void, intervalMs = 1000): Promise<Job> {
  for (;;) {
    const job = await getJob(id);
    if (!whileStatus.includes(job.status)) {
      if (job.status === 'error') throw new Error(job.error || 'Xatolik yuz berdi');
      return job;
    }
    onUpdate?.(job);
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

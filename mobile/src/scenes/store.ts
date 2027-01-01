import { Directory, File, Paths } from 'expo-file-system';
import type { SpeedId } from './script';

// Scene projects live on the phone: recorded takes are too valuable to lose when the app is closed,
// and too large to keep on the server. Each project is one JSON file; the takes sit next to them.
export type Take = { file: string; mimeType?: string; duration?: number }; // duration in seconds
// `manual`: added with "+", so it is kept even while it has neither text nor a take.
export type Scene = { id: string; text?: string; take?: Take; manual?: boolean };
export type SceneProject = {
  id: string; // also the file name
  script: string;
  speed: SpeedId;
  language: string; // spoken language of the scenes
  scenes: Scene[];
  updatedAt: number; // ms
};

export const MAX_SCENES = 20; // same limit as the server

let counter = 0;
export const newSceneId = () => `s${Date.now().toString(36)}${(counter++).toString(36)}`;

const userDir = (userId: string) => new Directory(Paths.document, 'scenes', userId);
const projectFile = (userId: string, id: string) => new File(userDir(userId), `${id}.json`);

// Only file names are stored: iOS changes the app's folder path on every update.
export const takeUri = (userId: string, take: Take) => new File(userDir(userId), take.file).uri;

export const newProject = (language = 'uz'): SceneProject => ({
  id: `p${newSceneId()}`, script: '', speed: 'normal', language, scenes: [], updatedAt: 0,
});

const isEmpty = (p: SceneProject) => !p.scenes.length && !p.script.trim();

export const projectTitle = (p: SceneProject) =>
  (p.scenes.find((s) => s.text)?.text ?? p.script.trim()).split('\n')[0] || 'Nomsiz loyiha';

// Newest first. The single project of older versions (project.json) is simply one of them.
export function listProjects(userId: string): SceneProject[] {
  const dir = userDir(userId);
  if (!dir.exists) return [];
  const projects = dir.list().flatMap((file) => {
    if (!(file instanceof File) || file.extension !== '.json') return [];
    try {
      const saved = JSON.parse(file.textSync());
      const project: SceneProject = {
        ...newProject(),
        updatedAt: file.modificationTime ?? 0,
        ...saved,
        id: file.name.slice(0, -'.json'.length),
      };
      // A take whose file is gone has to be recorded again.
      project.scenes = project.scenes
        .map((s) => (s.take && !new File(dir, s.take.file).exists ? { ...s, take: undefined } : s))
        .filter((s) => s.text || s.take || s.manual);
      return isEmpty(project) ? [] : [project];
    } catch {
      return []; // unreadable: left on disk, never overwritten
    }
  });
  return projects.sort((a, b) => b.updatedAt - a.updatedAt);
}

const takeFiles = (p: SceneProject) => p.scenes.flatMap((s) => (s.take ? [s.take.file] : []));

export const projectBytes = (userId: string, p: SceneProject) =>
  takeFiles(p).reduce((sum, name) => sum + (new File(userDir(userId), name).size ?? 0), 0);

// Writes the project, then deletes the takes this change removed from it. An empty project is not kept.
export function saveProject(userId: string, before: SceneProject, next: SceneProject) {
  const dir = userDir(userId);
  dir.create({ intermediates: true, idempotent: true });
  const file = projectFile(userId, next.id);
  if (!isEmpty(next)) file.write(JSON.stringify(next));
  else if (file.exists) file.delete();
  const used = new Set(takeFiles(next));
  for (const name of takeFiles(before)) if (!used.has(name)) discardFile(new File(dir, name).uri);
}

export function deleteProject(userId: string, project: SceneProject) {
  saveProject(userId, project, { ...project, script: '', scenes: [] });
}

export function deleteAllProjects(userId: string) {
  const dir = userDir(userId);
  if (dir.exists) dir.delete();
}

// Moves a recorded or picked video out of the cache, which the system may clear at any time.
export async function keepTake(userId: string, uri: string, mimeType?: string, duration?: number): Promise<Take> {
  userDir(userId).create({ intermediates: true, idempotent: true });
  const source = new File(uri);
  const file = `${newSceneId()}${source.extension || '.mp4'}`;
  await source.move(new File(userDir(userId), file));
  return { file, mimeType, duration };
}

export function discardFile(uri: string) {
  try {
    new File(uri).delete();
  } catch {}
}

// Scenes recorded in the app; the others are gallery clips.
export const isRecordable = (s: Scene) => !!s.text || !!s.manual;

// New script text: scenes whose text didn't change keep their take, scenes without text stay at the end.
export function applyScript(scenes: Scene[], texts: string[]): Scene[] {
  const old = scenes.filter((s) => s.text);
  const next = texts.map((text) => {
    const i = old.findIndex((s) => s.text === text);
    return i >= 0 ? old.splice(i, 1)[0] : { id: newSceneId(), text };
  });
  return [...next, ...scenes.filter((s) => !s.text)];
}

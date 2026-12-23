import { Directory, File, Paths } from 'expo-file-system';
import type { SpeedId } from './script';

// The current scene project lives on the phone until the video is made: recorded takes are too
// valuable to lose when the app is closed. One project per user.
export type Take = { file: string; mimeType?: string; duration?: number }; // duration in seconds
export type Scene = { id: string; text?: string; take?: Take };
export type SceneProject = { script: string; speed: SpeedId; scenes: Scene[] };

export const EMPTY_PROJECT: SceneProject = { script: '', speed: 'normal', scenes: [] };
export const MAX_SCENES = 20; // same limit as the server

let counter = 0;
export const newSceneId = () => `s${Date.now().toString(36)}${(counter++).toString(36)}`;

const userDir = (userId: string) => new Directory(Paths.document, 'scenes', userId);
const projectFile = (userId: string) => new File(userDir(userId), 'project.json');

// Only file names are stored: iOS changes the app's folder path on every update.
export const takeUri = (userId: string, take: Take) => new File(userDir(userId), take.file).uri;

export function loadProject(userId: string): SceneProject {
  try {
    const file = projectFile(userId);
    if (!file.exists) return EMPTY_PROJECT;
    const project = { ...EMPTY_PROJECT, ...JSON.parse(file.textSync()) } as SceneProject;
    // A take whose file is gone has to be recorded again.
    const scenes = project.scenes
      .map((s) => (s.take && !new File(userDir(userId), s.take.file).exists ? { ...s, take: undefined } : s))
      .filter((s) => s.text || s.take);
    return { ...project, scenes };
  } catch {
    return EMPTY_PROJECT;
  }
}

// Writes the project and deletes takes it no longer uses.
export function saveProject(userId: string, project: SceneProject) {
  const dir = userDir(userId);
  dir.create({ intermediates: true, idempotent: true });
  projectFile(userId).write(JSON.stringify(project));
  const used = new Set(['project.json', ...project.scenes.flatMap((s) => (s.take ? [s.take.file] : []))]);
  for (const item of dir.list()) if (item instanceof File && !used.has(item.name)) item.delete();
}

export function deleteProject(userId: string) {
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

// New script text: scenes whose text didn't change keep their take, gallery clips stay at the end.
export function applyScript(scenes: Scene[], texts: string[]): Scene[] {
  const old = scenes.filter((s) => s.text);
  const next = texts.map((text) => {
    const i = old.findIndex((s) => s.text === text);
    return i >= 0 ? old.splice(i, 1)[0] : { id: newSceneId(), text };
  });
  return [...next, ...scenes.filter((s) => !s.text)];
}

import type { Ops } from './worker.ts';

type Progress = (n: number) => void;
type Args<K extends keyof Ops> = Parameters<Ops[K]> extends [...infer A, Progress] ? A : Parameters<Ops[K]>;

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const waiting = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void; progress?: Progress }>();
let next = 0;

worker.addEventListener('message', ({ data }) => {
  const w = waiting.get(data.id);
  if (!w) return;
  if ('progress' in data) return w.progress?.(data.progress);
  waiting.delete(data.id);
  if ('error' in data) w.reject(new Error(data.error));
  else w.resolve(data.value as never);
});
worker.addEventListener('error', () => {
  for (const w of waiting.values()) w.reject(new Error('Something broke in the background. Reload the page and try again.'));
  waiting.clear();
});

/** Runs an engine job off the main thread, so the page never freezes. */
export function call<K extends keyof Ops>(op: K, args: Args<K>, progress?: Progress): ReturnType<Ops[K]> {
  return new Promise((resolve, reject) => {
    waiting.set(++next, { resolve, reject, progress });
    worker.postMessage({ id: next, op, args });
  }) as ReturnType<Ops[K]>;
}

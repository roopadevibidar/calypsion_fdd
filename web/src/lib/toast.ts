// Tiny toast bus: call toast('Work order WO-1197 drafted') from anywhere.
export type ToastKind = 'ok' | 'warn' | 'error';
export interface Toast { id: number; text: string; kind: ToastKind }
let seq = 0;
export function toast(text: string, kind: ToastKind = 'ok') {
  window.dispatchEvent(new CustomEvent<Toast>('calypsion:toast', { detail: { id: ++seq, text, kind } }));
}

import { useSyncExternalStore } from 'react';

// Hands-free first aid: read a step aloud with the phone's own voice (Web Speech API).
const VOICE_LANG: Record<string, string> = { en: 'en-IN', te: 'te-IN', hi: 'hi-IN' };

export function canSpeak(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

const noop = () => () => {};

/** canSpeak() for rendering: false on the server and while hydrating, then the real answer. */
export function useCanSpeak(): boolean {
  return useSyncExternalStore(noop, canSpeak, () => false);
}

export function speak(text: string, lang = 'en'): void {
  if (!canSpeak()) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const want = VOICE_LANG[lang] ?? 'en-IN';
  u.lang = want;
  const voice = synth.getVoices().find((v) => v.lang === want) ?? synth.getVoices().find((v) => v.lang.startsWith(want.slice(0, 2)));
  if (voice) u.voice = voice;
  u.rate = 0.95;
  synth.speak(u);
}

export function stopSpeaking(): void {
  if (canSpeak()) window.speechSynthesis.cancel();
}

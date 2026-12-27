/** Browser SpeechSynthesis commentary "Radio Mode" & Voice recognition helper. */

export const speaking = (): boolean => typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking;

export interface SpeakCallbacks {
  onEnd?: () => void;
  onError?: () => void;
}

export function speakText(text: string, rate = 1.08, lang = 'en-IN', callbacks?: SpeakCallbacks): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    callbacks?.onEnd?.();
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = rate;
    utter.pitch = 1.02;
    utter.lang = lang;
    const voices = window.speechSynthesis.getVoices();
    const preferred =
      voices.find((v) => v.lang.replace('_', '-') === lang) ||
      voices.find((v) => v.lang.startsWith(lang.slice(0, 2)));
    if (preferred) utter.voice = preferred;
    if (callbacks?.onEnd) utter.onend = callbacks.onEnd;
    if (callbacks?.onError) utter.onerror = callbacks.onError;
    window.speechSynthesis.speak(utter);
  } catch {
    callbacks?.onError?.();
  }
}

export function stopSpeaking(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

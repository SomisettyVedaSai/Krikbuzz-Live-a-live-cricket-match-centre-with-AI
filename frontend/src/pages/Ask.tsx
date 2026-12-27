import React, { useEffect, useId, useRef, useState } from 'react';
import { Mic, Play, RotateCcw, Send, ShieldCheck, Sparkles, Square, Volume2, VolumeX } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { getPrefs } from '../lib/prefs';
import { navigate } from '../lib/router';
import { speakText, stopSpeaking } from '../lib/sound';
import { useMatch } from '../state/match';
import type { AskAnswer } from '../types';

interface Turn { id: number; q: string; a: AskAnswer | null; error?: string; spoken?: boolean }
const KIND: Record<AskAnswer['sections'][number]['kind'], { label: string; colour: string }> = {
  verified: { label: 'Verified data', colour: 'var(--live)' },
  analysis: { label: 'Statistical est.', colour: 'var(--four)' },
  tactical: { label: 'Tactical read', colour: 'var(--willow)' },
  hypothetical: { label: 'What if', colour: 'var(--leather)' },
  rule: { label: 'Rule', colour: 'var(--soft)' },
};
const ACCENTS = [
  { fg: 'var(--accent)', bg: 'var(--accent-wash)' },
  { fg: 'var(--four)', bg: 'color-mix(in srgb, var(--four) 12%, transparent)' },
  { fg: 'var(--willow)', bg: 'var(--willow-wash)' },
  { fg: 'var(--leather)', bg: 'var(--leather-wash)' },
];
const store = new Map<string, Turn[]>();

export const Ask: React.FC = () => {
  const { id, live, select } = useMatch();
  const [turns, setTurns] = useState<Turn[]>(() => store.get(id) ?? []);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakingId, setSpeakingId] = useState<number | null>(null);
  const [voiceNote, setVoiceNote] = useState('');
  const [ideas, setIdeas] = useState<string[]>([]);
  const inputId = useId();
  const end = useRef<HTMLDivElement>(null);
  const rec = useRef<any>(null);
  const transcriptRef = useRef('');
  const sentFinalRef = useRef(false);
  useEffect(() => { store.set(id, turns); }, [id, turns]);
  useEffect(() => { api.askSuggestions(id).then((r) => setIdeas(r.suggestions ?? [])).catch(() => {}); }, [id, live?.current_innings, live?.status]);
  useEffect(() => { if (turns.length) end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [turns]);
  useEffect(() => () => { rec.current?.abort?.(); stopSpeaking(); }, []);

  const readAloud = (turnId: number, answer: string) => {
    if (speakingId === turnId) { stopSpeaking(); setSpeakingId(null); return; }
    stopSpeaking();
    setSpeakingId(turnId);
    const done = () => setSpeakingId((cur) => (cur === turnId ? null : cur));
    speakText(answer, 1.02, getPrefs().language === 'hi' ? 'hi-IN' : 'en-IN', { onEnd: done, onError: done });
  };

  const send = async (q: string, spoken = false) => {
    q = q.trim();
    if (q.length < 2 || busy) return;
    const key = Date.now();
    setTurns((t) => [...t, { id: key, q, a: null }]);
    setText('');
    setBusy(true);
    try {
      const a = await api.askMatch(id, q);
      setTurns((t) => t.map((x) => (x.id === key ? { ...x, a } : x)));
      if (spoken) readAloud(key, a.answer);
    } catch (e) {
      setTurns((t) => t.map((x) => (x.id === key ? { ...x, error: e instanceof ApiError ? e.message : 'Something went wrong.' } : x)));
    } finally { setBusy(false); }
  };

  const listen = () => {
    setVoiceNote('');
    if (listening) { rec.current?.stop(); return; }
    const Rec = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!Rec) { setVoiceNote('This browser has no speech recognition. Chrome, Edge and Safari do.'); return; }
    const r = (rec.current = new Rec());
    transcriptRef.current = '';
    sentFinalRef.current = false;
    r.lang = getPrefs().language === 'hi' ? 'hi-IN' : 'en-IN';
    r.continuous = false;
    r.maxAlternatives = 1;
    r.interimResults = true;
    r.onstart = () => { setListening(true); setVoiceNote('Listening… speak your question.'); };
    r.onend = () => {
      setListening(false);
      const heard = transcriptRef.current.trim();
      transcriptRef.current = '';
      if (!sentFinalRef.current && heard.length >= 2) {
        sentFinalRef.current = true;
        setVoiceNote('');
        void send(heard, true);
      } else if (!sentFinalRef.current) {
        setVoiceNote('');
      }
    };
    r.onerror = (e: any) => {
      setListening(false);
      sentFinalRef.current = true;
      setVoiceNote(
        e.error === 'not-allowed' || e.error === 'service-not-allowed'
          ? 'Microphone access is blocked for this site. Allow it in the browser and try again.'
          : e.error === 'no-speech'
            ? "Didn't hear anything. Try again."
            : e.error === 'audio-capture'
              ? 'No microphone was found on this device.'
              : 'Voice input stopped. Try again or type instead.'
      );
    };
    r.onresult = (e: any) => {
      let full = '';
      let hasFinal = false;
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        full += res[0]?.transcript ?? '';
        if (res.isFinal) hasFinal = true;
      }
      const clean = full.trim();
      transcriptRef.current = clean;
      setText(clean);
      if (hasFinal && clean.length >= 2) {
        sentFinalRef.current = true;
        setVoiceNote('');
        void send(clean, true);
      }
    };
    try {
      r.start();
    } catch {
      setListening(false);
      setVoiceNote('Could not start voice input. Try again or type your question.');
    }
  };

  const suggestions = turns.length ? turns[turns.length - 1].a?.suggestions ?? [] : ideas;
  return (
    <div className="mx-auto flex max-w-[62rem] flex-col px-4 py-6 sm:px-6 lg:py-8" style={{ minHeight: 'calc(100dvh - 10rem)' }}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className={turns.length ? '' : '!text-[clamp(2.3rem,4.6vw,3.6rem)] !leading-[0.98]'}>Ask the match</h1>
          <p className="text-soft mt-2 max-w-[56ch] text-[1.04rem] leading-snug">Every number is calculated from the stored balls{live ? ` of ${live.title}` : ''}. When the data can't answer, it refuses instead of guessing.</p>
        </div>
        {turns.length > 0 && <button type="button" className="btn btn-small" aria-label="Clear conversation" onClick={() => { setTurns([]); store.delete(id); stopSpeaking(); setSpeakingId(null); }}><RotateCcw size={16} /> Clear</button>}
      </div>

      <div className="mt-7 flex-1 space-y-5 pb-6" aria-live="polite">
        {!turns.length && ideas.length > 0 && (
          <div className="space-y-4">
            <ul className="grid gap-3 sm:grid-cols-2" aria-label="Questions to try">
              {ideas.map((s, i) => {
                const tone = ACCENTS[i % ACCENTS.length];
                return (
                  <li key={s}>
                    <button
                      type="button"
                      onClick={() => void send(s)}
                      className="panel group flex min-h-28 w-full flex-col justify-between p-5 text-left transition-all hover:-translate-y-0.5 hover:border-[var(--line-strong)] hover:shadow-[var(--lift)]"
                    >
                      <span className="grid size-8 place-items-center rounded-lg" style={{ background: tone.bg, color: tone.fg }}>
                        <Sparkles size={16} aria-hidden />
                      </span>
                      <span className="mt-3 flex items-end justify-between gap-3">
                        <span className="text-[1.06rem] leading-snug font-bold">{s}</span>
                        <Send size={16} className="text-faint group-hover:text-accent mb-0.5 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="lbl flex flex-wrap items-center gap-2 text-xs">
              <ShieldCheck size={15} className="text-live shrink-0" aria-hidden />
              Try testing its guardrails too: ask “What is the weather in Paris?” or tap the mic to ask by voice.
            </p>
          </div>
        )}
        {turns.map((t) => (
          <article key={t.id} className="space-y-3">
            <p className="bg-accent-fill ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm px-4 py-2.5 font-medium text-white shadow-sm">{t.q}</p>
            {!t.a && !t.error && (
              <div className="panel flex w-fit items-center gap-2 px-4 py-3" role="status">
                <span className="sr-only">Working it out</span>
                {[0, 1, 2].map((i) => <i key={i} className="bg-accent size-2 rounded-full" style={{ animation: `pulse-dot 1s ${i * 0.18}s infinite` }} />)}
                <span className="text-soft text-sm">Counting the stored balls…</span>
              </div>
            )}
            {t.error && (
              <p className="panel text-leather px-4 py-3 text-sm" style={{ background: 'var(--leather-wash)', borderColor: 'color-mix(in srgb, var(--leather) 35%, transparent)' }}>
                {t.error} <button type="button" className="ml-2 font-semibold underline" onClick={() => { setTurns((x) => x.filter((y) => y.id !== t.id)); void send(t.q); }}>Ask again</button>
              </p>
            )}
            {t.a && (
              <div className="panel p-4 sm:p-5">
                <p className="max-w-[66ch] text-[1.03rem] leading-relaxed">{t.a.answer}</p>
                {!t.a.refused && t.a.sections.length > 1 && (
                  <ul className="mt-4 space-y-2 text-sm">
                    {t.a.sections.map((s, i) => (
                      <li key={i} className="bg-raised/75 border-line grid grid-cols-1 gap-1 rounded-xl border px-3.5 py-2.5 sm:grid-cols-[8.5rem_1fr] sm:gap-3">
                        <span className="flex items-center gap-2 font-semibold"><i className="size-2 shrink-0 rounded-full" style={{ background: KIND[s.kind].colour }} />{KIND[s.kind].label}</span>
                        <span className="text-soft">{s.text}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {t.a.evidence.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {t.a.evidence.map((e, i) => (e.seq ? (
                      <button key={i} type="button" className="bg-raised border-line hover:border-accent inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-left text-sm transition-colors" onClick={() => { select(e.seq!); navigate(`/m/${id}`); }}>
                        <span className="text-faint">{e.label}</span> <b>{e.value}</b> <span className="text-accent inline-flex items-center gap-1 font-semibold underline underline-offset-2"><Play size={11} fill="currentColor" aria-hidden />Watch</span>
                      </button>
                    ) : (
                      <span key={i} className="bg-raised border-line inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm">
                        <span className="text-faint">{e.label}</span> <b className="tnum">{e.value}</b>
                      </span>
                    )))}
                  </div>
                )}
                <div className="border-line lbl mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t pt-3">
                  {!t.a.refused && t.a.verified_numbers && <span className="text-live inline-flex items-center gap-1 font-semibold"><ShieldCheck size={14} aria-hidden /> Verified against {t.a.as_of.balls} balls</span>}
                  <span>{t.a.refused ? t.a.missing || 'Not in the match data' : `As of ${t.a.as_of.overs} overs`}{t.a.simulated ? ', simulated match' : ''}</span>
                  {t.a.provider !== 'match-data' && <span>Worded by {t.a.provider}</span>}
                  <button type="button" className="hover:text-ink ml-auto inline-flex items-center gap-1.5 font-semibold underline underline-offset-2" onClick={() => readAloud(t.id, t.a!.answer)}>
                    {speakingId === t.id ? <><VolumeX size={14} aria-hidden /> Stop</> : <><Volume2 size={14} aria-hidden /> Listen</>}
                  </button>
                </div>
              </div>
            )}
          </article>
        ))}
        <div ref={end} />
      </div>

      <div className="bg-page/90 sticky bottom-[4.25rem] mt-6 rounded-t-2xl pt-2 pb-3 backdrop-blur-md lg:bottom-0">
        {turns.length > 0 && suggestions.length > 0 && (
          <div className="no-bar mb-2.5 flex gap-2 overflow-x-auto pb-1">
            {suggestions.map((s) => <button key={s} type="button" className="chip" onClick={() => void send(s)} disabled={busy}>{s}</button>)}
          </div>
        )}
        <form className="panel flex items-center gap-2 p-1.5" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
          <label htmlFor={inputId} className="sr-only">Your question</label>
          <input id={inputId} className="field !min-h-11 !border-0 !bg-transparent !shadow-none" value={text} onChange={(e) => setText(e.target.value)} maxLength={400} placeholder={listening ? 'Listening…' : 'Ask who bowled best, turning points, or rules…'} enterKeyHint="send" />
          <button
            type="button"
            className={`btn !min-h-11 !px-3.5 ${listening ? '!border-transparent !text-white' : ''}`}
            style={listening ? { background: 'var(--leather-fill)' } : undefined}
            aria-pressed={listening}
            aria-label={listening ? 'Stop listening' : 'Ask by voice'}
            onClick={listen}
          >
            {listening ? (
              <span className="inline-flex h-5 items-center gap-0.5" aria-hidden="true">
                <i className="voice-bar" style={{ animationDelay: '0ms' }} />
                <i className="voice-bar" style={{ animationDelay: '150ms' }} />
                <i className="voice-bar" style={{ animationDelay: '300ms' }} />
                <Square size={11} fill="currentColor" className="ml-1" />
              </span>
            ) : <Mic size={18} />}
          </button>
          <button type="submit" className="btn btn-main !min-h-11 !px-4" disabled={busy || text.trim().length < 2} aria-label="Ask"><Send size={17} /></button>
        </form>
        {voiceNote && <p className="text-soft mt-2 px-1 text-sm" role="status">{voiceNote}</p>}
      </div>
    </div>
  );
};

import { useState } from 'react';

interface SpeechRecognitionCtor {
  new (): {
    lang: string;
    interimResults: boolean;
    maxAlternatives: number;
    onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
    onerror: (() => void) | null;
    onend: (() => void) | null;
    start(): void;
  };
}

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function VoiceAskButton({
  onTranscript,
}: {
  onTranscript: (text: string) => void;
}) {
  const ctor = getSpeechCtor();
  const [listening, setListening] = useState(false);

  if (!ctor) return null;

  function startListening() {
    if (!ctor || listening) return;
    const rec = new ctor();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    setListening(true);

    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) onTranscript(transcript);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  }

  return (
    <button
      type="button"
      onClick={startListening}
      aria-label={listening ? 'Listening for voice question' : 'Ask by voice'}
      className={`shrink-0 min-h-[44px] min-w-[44px] px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
        listening
          ? 'border-[var(--wicket)] bg-[var(--wicket)]/20 text-[var(--wicket)]'
          : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text)]'
      }`}
    >
      {listening ? 'Listening' : 'Mic'}
    </button>
  );
}

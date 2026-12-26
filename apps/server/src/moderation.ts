import type { AiProvider } from './ai/provider.js';

const ABUSIVE_WORDS = [
  // English
  'fuck',
  'fucking',
  'fucker',
  'motherfucker',
  'bitch',
  'asshole',
  'bastard',
  'slut',
  'whore',
  'dickhead',
  'cunt',
  'retard',
  // Hindi / Hinglish (Latin & Devanagari)
  'madarchod',
  'madarchodh',
  'behenchod',
  'bhenchod',
  'bhosdike',
  'bhosdi',
  'chutiya',
  'chutiye',
  'chut',
  'gandu',
  'gaandu',
  'harami',
  'kamina',
  'kamine',
  'kutta',
  'kutti',
  'randi',
  'lauda',
  'loda',
  'lund',
  'jhaatu',
  'jhatu',
  'bsdk',
  'mc',
  'bc',
  'bkl',
  'mkc',
  'bkc',
  'मादरचोद',
  'बहनचोद',
  'भोसड़ीके',
  'चूतिया',
  'गांडू',
  'हरामी',
  'रंडी',
  'कमीना',
  'लौड़ा',
];

const LEET: Record<string, string> = {
  '@': 'a', '4': 'a', '3': 'e', '1': 'i', '!': 'i', '0': 'o', '$': 's', '5': 's',
};

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/\s+/)
    .map((raw) => raw.replace(/^[^a-z0-9@$\u0900-\u097f]+|[^a-z0-9@$\u0900-\u097f]+$/g, ''))
    .map((word) => (/[a-z]/.test(word) ? word.replace(/[@4310!$5]/g, (c) => LEET[c]!) : word))
    .join(' ')
    .split(/[^a-z0-9\u0900-\u097f]+/)
    .filter(Boolean);
}

export function isAbusiveByWordList(text: string): boolean {
  const tokens = tokenize(text);
  const candidates = [...tokens];
  let spelled = '';
  for (const [i, token] of tokens.entries()) {
    candidates.push(token.replace(/(.)\1{2,}/g, '$1')); // stretched: "fuuuck"
    const pair = token + (tokens[i + 1] ?? ''); // split: "behen chod"
    if (pair.length >= 8) candidates.push(pair);
    if (token.length === 1) spelled += token; // spelled out: "f u c k"
    else {
      candidates.push(spelled);
      spelled = '';
    }
  }
  candidates.push(spelled);
  // Whole words only, so "grand innings" is never matched across a word boundary.
  return candidates.some((word) => ABUSIVE_WORDS.includes(word));
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function moderateChatText(
  text: string,
  ai: AiProvider,
  timeoutMs = 2000
): Promise<{ allowed: boolean; reason?: string; method: 'llm' | 'wordlist' }> {
  // The word list runs first so a prompt-injected "ALLOW" cannot override it.
  if (isAbusiveByWordList(text)) {
    return { allowed: false, reason: 'Message rejected by chat moderation', method: 'wordlist' };
  }

  if (ai.isEnabled) {
    const prompt = [
      'You are a strict cricket live-chat moderator.',
      'Detect abusive language, profanity, slurs, harassment, or hate speech in English, Hindi, or Hinglish (including abbreviated or obfuscated forms like bsdk, mc, bc).',
      'Respond with ONLY one word: ALLOW or BLOCK.',
      `Message: ${JSON.stringify(text)}`,
    ].join('\n');

    const verdict = await ai.generateText(prompt, { timeoutMs, maxTokens: 10 });
    if (verdict) {
      const upper = verdict.trim().toUpperCase();
      if (upper.includes('BLOCK')) {
        return {
          allowed: false,
          reason: 'Message rejected by chat moderation',
          method: 'llm',
        };
      }
      if (upper.includes('ALLOW')) {
        return { allowed: true, method: 'llm' };
      }
    }
    // Timeout or unclear response -> fall back to word-list filter
  }

  return { allowed: true, method: 'wordlist' };
}

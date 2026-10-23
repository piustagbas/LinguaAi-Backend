const LANGUAGE_CODES: Record<string, string> = {
  'English': 'en',
  'Spanish': 'es',
  'French': 'fr',
  'German': 'de',
  'Italian': 'it',
  'Portuguese': 'pt',
  'Chinese': 'zh-CN',
  'Japanese': 'ja',
  'Korean': 'ko',
  'Arabic': 'ar',
  'Hindi': 'hi',
  'Russian': 'ru',
  'Dutch': 'nl',
  'Swedish': 'sv',
  'Norwegian': 'no',
  'Danish': 'da',
  'Finnish': 'fi',
  'Polish': 'pl',
  'Czech': 'cs',
  'Turkish': 'tr',
  'Greek': 'el',
  'Hebrew': 'he',
  'Thai': 'th',
  'Vietnamese': 'vi',
  'Indonesian': 'id',
  'Malay': 'ms',
  'Yoruba': 'yo',
  'Igbo': 'ig',
  'Hausa': 'ha',
  'Efik': 'efi',
  'Urhobo': 'urh',
};

const CODE_TO_NAME: Record<string, string> = {};
for (const [name, code] of Object.entries(LANGUAGE_CODES)) {
  CODE_TO_NAME[code] = name;
}

/** Short / alternate codes clients may send that aren't exact LANGUAGE_CODES values */
const CODE_ALIASES: Record<string, string> = {
  zh: 'zh-CN',
  'zh-cn': 'zh-CN',
  'zh-tw': 'zh-CN',
  'zh-hans': 'zh-CN',
  'zh-hant': 'zh-CN',
  iw: 'he', // legacy Hebrew
  nb: 'no',
  nn: 'no',
};

export function getLanguageCode(language: string): string {
  if (!language?.trim()) return 'en';
  const raw = language.trim();
  // Accept both full names ('Spanish') and ISO codes ('es' / 'zh-CN')
  if (LANGUAGE_CODES[raw]) return LANGUAGE_CODES[raw];
  if (CODE_TO_NAME[raw]) return raw;

  const lower = raw.toLowerCase();
  if (CODE_ALIASES[lower]) return CODE_ALIASES[lower];
  if (CODE_TO_NAME[lower]) return lower;

  // Prefix match: 'zh-CN' / 'zh' style when only base code known
  const base = lower.split('-')[0];
  if (CODE_ALIASES[base]) return CODE_ALIASES[base];
  if (CODE_TO_NAME[base]) return base;

  return 'en';
}

export async function translateText(
  text: string,
  sourceLanguage: string,
  targetLanguage: string,
): Promise<string> {
  if (!text?.trim()) return '';
  if (sourceLanguage === targetLanguage) return text;

  const sourceCode = getLanguageCode(sourceLanguage);
  const targetCode = getLanguageCode(targetLanguage);

  try {
    // 1. LibreTranslate (free, self-hostable) — preferred
    if (process.env.LIBRETRANSLATE_URL) {
      try {
        return await translateWithLibreTranslate(text, sourceCode, targetCode);
      } catch (err) {
        console.error('LibreTranslate failed, falling back:', err);
      }
    }
    // 2. Google Translate API (paid)
    if (process.env.GOOGLE_TRANSLATE_API_KEY) {
      return await translateGoogle(text, sourceCode, targetCode);
    }
    // 3. DeepL (paid, free tier available)
    if (process.env.DEEPL_API_KEY) {
      return await translateDeepL(text, sourceCode, targetCode);
    }
    // 4. Google Translate fallback (free, no key required)
    return await translateFallback(text, sourceCode, targetCode);
  } catch (error) {
    console.error('Translation error:', error);
    try {
      return await translateFallback(text, sourceCode, targetCode);
    } catch {
      return `[${targetLanguage}] ${text}`;
    }
  }
}

async function translateWithLibreTranslate(text: string, source: string, target: string): Promise<string> {
  const url = `${process.env.LIBRETRANSLATE_URL}/translate`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      q: text,
      source,
      target,
      format: 'text',
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`LibreTranslate error (${res.status}): ${errText}`);
  }

  const data: any = await res.json();
  return data?.translatedText || text;
}

async function translateGoogle(text: string, source: string, target: string): Promise<string> {
  const url = `https://translation.googleapis.com/language/translate/v2`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${process.env.GOOGLE_TRANSLATE_API_KEY}`,
    },
    body: JSON.stringify({
      q: text,
      source,
      target,
      format: 'text',
    }),
  });

  const data: any = await res.json();
  return data?.data?.translations?.[0]?.translatedText || text;
}

async function translateDeepL(text: string, source: string, target: string): Promise<string> {
  const url = 'https://api-free.deepl.com/v2/translate';
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': `DeepL-Auth-Key ${process.env.DEEPL_API_KEY}`,
    },
    body: new URLSearchParams({
      text,
      source_lang: source.toUpperCase(),
      target_lang: target.toUpperCase(),
    }),
  });

  const data: any = await res.json();
  return data?.translations?.[0]?.text || text;
}

async function translateFallback(text: string, source: string, target: string): Promise<string> {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${source}&tl=${target}&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url);
  const data: any = await res.json();

  if (data?.[0]) {
    return data[0].map((segment: any) => segment[0]).join('');
  }
  return text;
}

export const calculateTranslationCost = (textLength: number): number => {
  const costPerChar = 0.001;
  return Math.max(0.01, Math.round(textLength * costPerChar * 1000) / 1000);
};

export const calculateCallCostPerMinute = (): number => {
  return 0.05;
};

export const calculateMessageCost = (): number => {
  return 0.01;
};

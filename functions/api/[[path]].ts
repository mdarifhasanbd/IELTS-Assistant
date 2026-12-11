import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  buildNewsCollectionPrompt,
  buildPracticeEvaluationPrompt,
  buildPracticePromptInstructions,
  buildTutorSystemInstruction,
} from '../../shared/ieltsPrompts.ts';
import type { LanguagePref, PracticeModule } from '../../shared/types.ts';

interface CloudflarePagesContext {
  request: Request;
  env: {
    GEMINI_API_KEY?: string;
  };
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    },
  });
}

function isRetryableOrModelError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  return (
    raw.includes('RESOURCE_EXHAUSTED') ||
    raw.includes('429') ||
    raw.includes('503') ||
    raw.includes('524') ||
    raw.includes('404') ||
    raw.includes('NOT_FOUND') ||
    raw.includes('UNAVAILABLE') ||
    lower.includes('high demand') ||
    lower.includes('not found') ||
    lower.includes('timed out')
  );
}

function withTimeout<T>(promise: Promise<T>, ms = 25000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = setTimeout(() => reject(new Error('Upstream AI request timed out.')), ms);
    promise.then(
      (val) => {
        clearTimeout(id);
        resolve(val);
      },
      (err) => {
        clearTimeout(id);
        reject(err);
      }
    );
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await withTimeout(fn(), 25000);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      const isNotFound = raw.includes('404') || raw.includes('NOT_FOUND');
      if (!isNotFound && attempt < maxRetries && isRetryableOrModelError(err)) {
        attempt += 1;
        await new Promise((resolve) => setTimeout(resolve, 900));
        continue;
      }
      throw err;
    }
  }
}

async function generateTextResilient(
  ai: GoogleGenAI,
  params: {
    contents: Parameters<GoogleGenAI['models']['generateContent']>[0]['contents'];
    config?: Record<string, unknown>;
    lowThinking?: boolean;
  }
) {
  const baseConfig = params.config ?? {};
  const primaryConfig = params.lowThinking
    ? { ...baseConfig, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
    : baseConfig;

  const candidates: { model: string; config: Record<string, unknown> }[] = [
    { model: 'gemini-4-hydrogen', config: primaryConfig },
    { model: 'gemini-3.8-flash', config: baseConfig },
    { model: 'gemini-3.1-flash-lite', config: baseConfig },
    { model: 'gemini-2.5-flash', config: baseConfig },
  ];

  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      return await withTimeout(
        ai.models.generateContent({
          model: candidate.model,
          contents: params.contents,
          config: candidate.config,
        }),
        15000
      );
    } catch (err) {
      lastError = err;
      if (isRetryableOrModelError(err)) {
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('GEMINI_API_KEY')) {
    return { status: 500, message: 'GEMINI_API_KEY secret is not configured in Cloudflare Pages.' };
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.toLowerCase().includes('high demand')) {
    return {
      status: 503,
      message: 'The AI server is temporarily busy due to high demand. Please tap again in a few seconds.',
    };
  }
  if (raw.includes('524') || raw.toLowerCase().includes('timed out')) {
    return {
      status: 504,
      message: 'The AI response took too long on this attempt. Please tap again.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Rate limit reached momentarily (too many requests per minute on free tier). Wait ~15 seconds and try again.',
    };
  }
  if (raw.includes('NOT_FOUND') || raw.includes('404')) {
    return {
      status: 404,
      message: 'Model unavailable for this API key. Please verify GEMINI_API_KEY in Cloudflare Pages.',
    };
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'API key rejected. Please verify GEMINI_API_KEY in Cloudflare Pages environment variables.',
    };
  }
  return { status: 500, message: raw || 'Unexpected server error.' };
}

export async function onRequest(context: CloudflarePagesContext): Promise<Response> {
  const { request, env } = context;
  const url = new URL(request.url);
  const route = url.pathname.replace(/^\/api/, '');

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
    });
  }

  if (route === '/health') {
    return jsonResponse({ ok: true, runtime: 'cloudflare-pages', liveWs: false });
  }

  const apiKey = env.GEMINI_API_KEY;
  if (!apiKey) {
    return jsonResponse({ error: 'GEMINI_API_KEY secret is not configured in Cloudflare Pages.' }, 500);
  }

  const ai = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  const ttsAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  try {
    const body = request.method === 'POST' ? await request.json() : {};

    if (route === '/tutor/chat') {
      const { message, history = [], languagePref = 'bilingual', targetBand = 9.0, newsContext = '' } = body as {
        message: string;
        history?: { role: 'user' | 'coach'; text: string }[];
        languagePref?: LanguagePref;
        targetBand?: number;
        newsContext?: string;
      };
      if (!message || typeof message !== 'string') {
        return jsonResponse({ error: 'Message is required.' }, 400);
      }

      const recentHistory = history
        .slice(-8)
        .map((m) => `${m.role === 'user' ? 'Arif Hasan' : 'Coach Alistair'}: ${m.text}`)
        .join('\n');
      const prompt = [
        recentHistory ? `Recent conversation:\n${recentHistory}\n` : '',
        newsContext ? `Active news topic context:\n${newsContext}\n` : '',
        `Arif Hasan's latest message:\n"${message}"`,
      ]
        .filter(Boolean)
        .join('\n');

      const response = await generateTextResilient(ai, {
        contents: prompt,
        lowThinking: true,
        config: {
          systemInstruction: buildTutorSystemInstruction(languagePref, targetBand),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              replyEn: { type: Type.STRING },
              banglaNote: { type: Type.STRING },
              spokenScript: { type: Type.STRING },
              detectedBand: { type: Type.NUMBER },
              needsUpgrade: { type: Type.BOOLEAN },
              upgradedVersion: { type: Type.STRING },
              correctionReason: { type: Type.STRING },
              topicTag: { type: Type.STRING },
              vocabUpgrades: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    original: { type: Type.STRING },
                    upgraded: { type: Type.STRING },
                    meaningBn: { type: Type.STRING },
                    example: { type: Type.STRING },
                  },
                  required: ['original', 'upgraded', 'meaningBn', 'example'],
                },
              },
            },
            required: [
              'replyEn',
              'banglaNote',
              'spokenScript',
              'detectedBand',
              'needsUpgrade',
              'upgradedVersion',
              'correctionReason',
              'topicTag',
              'vocabUpgrades',
            ],
          },
        },
      });
      return jsonResponse(JSON.parse((response.text ?? '{}').trim()));
    }

    if (route === '/tutor/tts') {
      const { text, style } = body as { text: string; style?: string };
      if (!text || typeof text !== 'string') {
        return jsonResponse({ error: 'Text is required for speech synthesis.' }, 400);
      }

      const response = await withRetry(() =>
        ttsAi.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: text.replace(/[*_`#]/g, '').slice(0, 1200),
                  speechMetadata: {
                    style:
                      style ||
                      'Articulate, warm British Oxford academic tutor speaking in Received Pronunciation (UK English) at a clear, measured pace',
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Charon' } },
            },
          },
        })
      );
      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        return jsonResponse({ error: 'No audio stream returned by speech synthesis.' }, 502);
      }
      return jsonResponse({ audioBase64: base64Audio, mimeType: 'audio/wav' });
    }

    if (route === '/tutor/transcribe') {
      const { audioBase64, mimeType = 'audio/webm' } = body as { audioBase64: string; mimeType?: string };
      if (!audioBase64) {
        return jsonResponse({ error: 'Audio payload is required.' }, 400);
      }
      const audioContents = {
        parts: [
          { inlineData: { mimeType, data: audioBase64 } },
          {
            text: 'Transcribe what Arif Hasan says accurately. He may speak English with a South Asian accent or mix occasional Bangla words. Output only the clean transcript text.',
          },
        ],
      };

      const transcribeModels = ['gemini-3.5-transcribe', 'gemini-3.8-flash', 'gemini-2.5-flash'];
      let lastErr: unknown;
      for (const model of transcribeModels) {
        try {
          const response = await withTimeout(
            ai.models.generateContent({
              model,
              contents: audioContents,
            }),
            24000
          );
          return jsonResponse({ transcript: (response.text ?? '').trim() });
        } catch (err) {
          lastErr = err;
          if (isRetryableOrModelError(err)) continue;
          throw err;
        }
      }
      throw lastErr;
    }

    if (route === '/news/collect') {
      const {
        outlets = ['BBC News', 'CNN', 'The Guardian / Sky News UK', 'The Daily Star', 'Dhaka Tribune'],
        topic = '',
      } = body as { outlets?: string[]; topic?: string };

      const groundedResponse = await generateTextResilient(ai, {
        contents: buildNewsCollectionPrompt(outlets, topic),
        lowThinking: true,
        config: { tools: [{ googleSearch: {} }] },
      });

      const groundingChunks = groundedResponse.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const verifiedLinks = groundingChunks
        .map((chunk) => ({ title: chunk.web?.title || '', uri: chunk.web?.uri || '' }))
        .filter((item) => item.uri);

      const structurePrompt = [
        'Convert the grounded news research below into a JSON array of 4 structured IELTS news briefings for Arif Hasan.',
        'Use ONLY verified facts and URLs from the research and grounded links.',
        `Grounded Research:\n${groundedResponse.text ?? ''}`,
        `Verified Grounded URLs:\n${JSON.stringify(verifiedLinks.slice(0, 12))}`,
      ].join('\n\n');

      const structured = await generateTextResilient(ai, {
        contents: structurePrompt,
        lowThinking: true,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                outlet: { type: Type.STRING },
                region: { type: Type.STRING },
                headline: { type: Type.STRING },
                summaryEn: { type: Type.STRING },
                summaryBn: { type: Type.STRING },
                keySentences: { type: Type.ARRAY, items: { type: Type.STRING } },
                writingEssayAngles: { type: Type.ARRAY, items: { type: Type.STRING } },
                discussionPrompt: { type: Type.STRING },
                vocabHighlights: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      term: { type: Type.STRING },
                      meaningBn: { type: Type.STRING },
                      bandLevel: { type: Type.STRING },
                    },
                    required: ['term', 'meaningBn', 'bandLevel'],
                  },
                },
                sourceUrl: { type: Type.STRING },
              },
              required: [
                'outlet',
                'region',
                'headline',
                'summaryEn',
                'summaryBn',
                'keySentences',
                'writingEssayAngles',
                'discussionPrompt',
                'vocabHighlights',
                'sourceUrl',
              ],
            },
          },
        },
      });
      return jsonResponse({ articles: JSON.parse((structured.text ?? '[]').trim()), groundedLinks: verifiedLinks });
    }

    if (route === '/daily/generate') {
      const { targetBand = 9.0, completedCount = 0, streakCount = 1 } = body as {
        targetBand?: number;
        completedCount?: number;
        streakCount?: number;
      };
      const today = new Date().toISOString().slice(0, 10);
      const response = await generateTextResilient(ai, {
        contents: `Today is ${today}. Create Arif Hasan's personalized daily IELTS training plan (target Band ${targetBand}, current streak ${streakCount} days, completed tasks so far ${completedCount}). Include 4 concise, engaging tasks across speaking, writing, news, and translation, plus a warm proactive British check-in greeting (with Bangla note) that asks about his progress.`,
        lowThinking: true,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              checkInGreetingEn: { type: Type.STRING },
              checkInGreetingBn: { type: Type.STRING },
              dailyWordOfTheDay: {
                type: Type.OBJECT,
                properties: {
                  term: { type: Type.STRING },
                  upgradedFrom: { type: Type.STRING },
                  meaningEn: { type: Type.STRING },
                  meaningBn: { type: Type.STRING },
                  exampleSentence: { type: Type.STRING },
                },
                required: ['term', 'upgradedFrom', 'meaningEn', 'meaningBn', 'exampleSentence'],
              },
              tasks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    module: { type: Type.STRING },
                    title: { type: Type.STRING },
                    prompt: { type: Type.STRING },
                    banglaHint: { type: Type.STRING },
                    targetBand: { type: Type.NUMBER },
                  },
                  required: ['module', 'title', 'prompt', 'banglaHint', 'targetBand'],
                },
              },
            },
            required: ['checkInGreetingEn', 'checkInGreetingBn', 'dailyWordOfTheDay', 'tasks'],
          },
        },
      });
      return jsonResponse(JSON.parse((response.text ?? '{}').trim()));
    }

    if (route === '/practice/generate') {
      const { module, targetBand = 9.0, topicSeed = '' } = body as {
        module: PracticeModule;
        targetBand?: number;
        topicSeed?: string;
      };
      const response = await generateTextResilient(ai, {
        contents: buildPracticePromptInstructions(module, targetBand, topicSeed),
        lowThinking: true,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              module: { type: Type.STRING },
              title: { type: Type.STRING },
              instructionsEn: { type: Type.STRING },
              instructionsBn: { type: Type.STRING },
              passageOrScript: { type: Type.STRING },
              cueCardBullets: { type: Type.ARRAY, items: { type: Type.STRING } },
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    question: { type: Type.STRING },
                    options: { type: Type.ARRAY, items: { type: Type.STRING } },
                    answerKey: { type: Type.STRING },
                    explanationEn: { type: Type.STRING },
                    explanationBn: { type: Type.STRING },
                  },
                  required: ['id', 'question', 'answerKey', 'explanationEn', 'explanationBn'],
                },
              },
              translationItems: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    direction: { type: Type.STRING },
                    sourceText: { type: Type.STRING },
                    contextNote: { type: Type.STRING },
                  },
                  required: ['id', 'direction', 'sourceText', 'contextNote'],
                },
              },
              targetBand: { type: Type.NUMBER },
            },
            required: ['module', 'title', 'instructionsEn', 'instructionsBn', 'targetBand'],
          },
        },
      });
      return jsonResponse(JSON.parse((response.text ?? '{}').trim()));
    }

    if (route === '/practice/evaluate') {
      const { module, promptTitle, userResponse, targetBand = 9.0 } = body as {
        module: PracticeModule;
        promptTitle: string;
        userResponse: string;
        targetBand?: number;
      };
      if (!userResponse || !userResponse.trim()) {
        return jsonResponse({ error: 'Please write or record your response first.' }, 400);
      }
      const response = await generateTextResilient(ai, {
        contents: buildPracticeEvaluationPrompt(module, promptTitle, userResponse, targetBand),
        lowThinking: true,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              bandScore: { type: Type.NUMBER },
              lexicalScore: { type: Type.NUMBER },
              grammarScore: { type: Type.NUMBER },
              coherenceScore: { type: Type.NUMBER },
              taskScore: { type: Type.NUMBER },
              feedbackEn: { type: Type.STRING },
              banglaExplanation: { type: Type.STRING },
              upgradedModelAnswer: { type: Type.STRING },
              vocabUpgrades: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    original: { type: Type.STRING },
                    upgraded: { type: Type.STRING },
                    meaningBn: { type: Type.STRING },
                    example: { type: Type.STRING },
                  },
                  required: ['original', 'upgraded', 'meaningBn', 'example'],
                },
              },
            },
            required: [
              'bandScore',
              'lexicalScore',
              'grammarScore',
              'coherenceScore',
              'taskScore',
              'feedbackEn',
              'banglaExplanation',
              'upgradedModelAnswer',
              'vocabUpgrades',
            ],
          },
        },
      });
      return jsonResponse(JSON.parse((response.text ?? '{}').trim()));
    }

    return jsonResponse({ error: `Unknown API route: ${route}` }, 404);
  } catch (err) {
    const { status, message } = formatApiError(err);
    return jsonResponse({ error: message }, status);
  }
}

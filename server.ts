import 'dotenv/config';
import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Modality, ThinkingLevel, Type, type LiveServerMessage } from '@google/genai';
import { WebSocketServer } from 'ws';
import {
  buildNewsCollectionPrompt,
  buildPracticeEvaluationPrompt,
  buildPracticePromptInstructions,
  buildTutorSystemInstruction,
} from './shared/ieltsPrompts.ts';
import type { LanguagePref, PracticeModule } from './shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

let sharedAi: GoogleGenAI | null = null;
let sharedV1BetaAi: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  if (!sharedAi) {
    sharedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedAi;
}

function getTtsClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  if (!sharedV1BetaAi) {
    sharedV1BetaAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedV1BetaAi;
}

const liveAi = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

function isTransientOrRateError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return (
    raw.includes('RESOURCE_EXHAUSTED') ||
    raw.includes('429') ||
    raw.includes('503') ||
    raw.includes('UNAVAILABLE') ||
    raw.toLowerCase().includes('high demand')
  );
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (attempt < maxRetries && isTransientOrRateError(err)) {
        const delayMs = attempt === 0 ? 1200 : 2500;
        attempt += 1;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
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

  try {
    return await withRetry(
      () =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: params.contents,
          config: primaryConfig,
        }),
      1
    );
  } catch (err) {
    if (isTransientOrRateError(err)) {
      return await withRetry(
        () =>
          ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents: params.contents,
            config: baseConfig,
          }),
        1
      );
    }
    throw err;
  }
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('GEMINI_API_KEY')) {
    return { status: 500, message: 'Server API key is missing. Please configure GEMINI_API_KEY in Settings > Secrets.' };
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.toLowerCase().includes('high demand')) {
    return { status: 503, message: 'The AI server is temporarily busy due to high demand. Please tap again in a few seconds.' };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return { status: 429, message: 'Rate limit reached momentarily (too many requests per minute on free tier). Wait ~15 seconds and try again.' };
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')) {
    return { status: 403, message: 'API key rejected. Please verify GEMINI_API_KEY in Settings > Secrets.' };
  }
  return { status: 500, message: raw || 'Unexpected server error.' };
}

const app = express();
app.use(express.json({ limit: '15mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'albion-ielts-studio', runtime: 'express', liveWs: true });
});

// 1. Bilingual British IELTS Tutor Chat
app.post('/api/tutor/chat', async (req, res) => {
  try {
    const {
      message,
      history = [],
      languagePref = 'bilingual',
      targetBand = 9.0,
      newsContext = '',
    } = req.body as {
      message: string;
      history?: { role: 'user' | 'coach'; text: string }[];
      languagePref?: LanguagePref;
      targetBand?: number;
      newsContext?: string;
    };

    if (!message || typeof message !== 'string') {
      res.status(400).json({ error: 'Message is required.' });
      return;
    }

    const ai = getGeminiClient();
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
            replyEn: { type: Type.STRING, description: 'Natural British English reply from Coach Alistair addressing Arif.' },
            banglaNote: { type: Type.STRING, description: 'Clear, friendly Bangla explanation of corrections, vocabulary, or task tips.' },
            spokenScript: { type: Type.STRING, description: 'Clean British English text only (no markdown or Bangla) ready for British TTS.' },
            detectedBand: { type: Type.NUMBER, description: 'Estimated IELTS Band of Arif input from 4.0 to 9.0.' },
            needsUpgrade: { type: Type.BOOLEAN, description: 'True if input contains vocabulary/grammar below Band 7.0 or Banglish needing refinement.' },
            upgradedVersion: { type: Type.STRING, description: 'Full Band 8.5-9.0 British English rewrite of Arif message.' },
            correctionReason: { type: Type.STRING, description: 'Concise explanation of why the upgraded version scores higher.' },
            topicTag: { type: Type.STRING, description: 'Short 1-2 word topic label.' },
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
          required: ['replyEn', 'banglaNote', 'spokenScript', 'detectedBand', 'needsUpgrade', 'upgradedVersion', 'correctionReason', 'topicTag', 'vocabUpgrades'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (err) {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

// 2. British Accent Text-to-Speech (WAV)
app.post('/api/tutor/tts', async (req, res) => {
  try {
    const { text, style } = req.body as { text: string; style?: string };
    if (!text || typeof text !== 'string') {
      res.status(400).json({ error: 'Text is required for speech synthesis.' });
      return;
    }

    const ttsAi = getTtsClient();
    const cleanedText = text.replace(/[*_`#]/g, '').slice(0, 1200);

    const response = await withRetry(() =>
      ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanedText,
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
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Charon' },
            },
          },
        },
      })
    );

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      res.status(502).json({ error: 'No audio stream returned by speech synthesis.' });
      return;
    }

    res.json({ audioBase64: base64Audio, mimeType: 'audio/wav' });
  } catch (err) {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

// 3. Voice Recording Transcription
app.post('/api/tutor/transcribe', async (req, res) => {
  try {
    const { audioBase64, mimeType = 'audio/webm' } = req.body as {
      audioBase64: string;
      mimeType?: string;
    };
    if (!audioBase64) {
      res.status(400).json({ error: 'Audio payload is required.' });
      return;
    }

    const ai = getGeminiClient();
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: audioBase64,
              },
            },
            {
              text: 'Transcribe what Arif Hasan says accurately. He may speak English with a South Asian accent or mix occasional Bangla words. Preserve his exact words cleanly.',
            },
          ],
        },
      })
    );

    res.json({ transcript: (response.text ?? '').trim() });
  } catch (err) {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

// 4. Daily Live News Collector (BBC, CNN, UK Channels, Bangladeshi English Dailies)
app.post('/api/news/collect', async (req, res) => {
  try {
    const {
      outlets = ['BBC News', 'CNN', 'The Guardian / Sky News UK', 'The Daily Star', 'Dhaka Tribune'],
      topic = '',
    } = req.body as { outlets?: string[]; topic?: string };

    const ai = getGeminiClient();

    // Step 1: Search live web using Google Search grounding
    const groundedResponse = await generateTextResilient(ai, {
      contents: buildNewsCollectionPrompt(outlets, topic),
      lowThinking: true,
      config: {
        tools: [{ googleSearch: {} }],
      },
    });

    const groundingChunks =
      groundedResponse.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    const verifiedLinks = groundingChunks
      .map((chunk) => ({
        title: chunk.web?.title || '',
        uri: chunk.web?.uri || '',
      }))
      .filter((item) => item.uri);

    // Step 2: Structure into clean editorial IELTS News Digest cards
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
              region: { type: Type.STRING, description: 'One of: UK & BBC, Global / CNN, Bangladesh Daily' },
              headline: { type: Type.STRING },
              summaryEn: { type: Type.STRING },
              summaryBn: { type: Type.STRING },
              keySentences: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              writingEssayAngles: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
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

    const articles = JSON.parse((structured.text ?? '[]').trim());
    res.json({ articles, groundedLinks: verifiedLinks });
  } catch (err) {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

// 5. Generate Daily Personalized Tasks & Proactive Check-In
app.post('/api/daily/generate', async (req, res) => {
  try {
    const { targetBand = 9.0, completedCount = 0, streakCount = 1 } = req.body as {
      targetBand?: number;
      completedCount?: number;
      streakCount?: number;
    };

    const ai = getGeminiClient();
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
                  module: { type: Type.STRING, description: 'speaking, writing, listening, reading, translation, or news' },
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

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (err) {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

// 6. Generate Practice Drill (Speaking, Writing, Listening, Reading, Translation)
app.post('/api/practice/generate', async (req, res) => {
  try {
    const { module, targetBand = 9.0, topicSeed = '' } = req.body as {
      module: PracticeModule;
      targetBand?: number;
      topicSeed?: string;
    };

    const ai = getGeminiClient();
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
            cueCardBullets: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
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

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (err) {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

// 7. Evaluate Practice Submission (Band score + Band 7+ rewrite + Bangla breakdown)
app.post('/api/practice/evaluate', async (req, res) => {
  try {
    const { module, promptTitle, userResponse, targetBand = 9.0 } = req.body as {
      module: PracticeModule;
      promptTitle: string;
      userResponse: string;
      targetBand?: number;
    };

    if (!userResponse || !userResponse.trim()) {
      res.status(400).json({ error: 'Please write or record your response first.' });
      return;
    }

    const ai = getGeminiClient();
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

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (err) {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/api/live-call' });

  wss.on('connection', async (clientWs, req) => {
    const clientLive = liveAi || getTtsClient();
    const urlParams = new URL(req.url || '/api/live-call', 'http://localhost').searchParams;
    const targetBand = Number(urlParams.get('targetBand') || 9.0);
    const languagePref = (urlParams.get('languagePref') || 'bilingual') as LanguagePref;
    const topic = urlParams.get('topic') || '';

    const langHint =
      languagePref === 'bangla'
        ? 'When Arif seems unsure or asks in Bangla, explain gently in clear Bangla while demonstrating the exact Band 9.0 British English sentence aloud.'
        : languagePref === 'english'
        ? 'Speak in natural British English (Received Pronunciation), using Bangla only if Arif switches to Bangla first.'
        : 'Speak primarily in crisp Oxford British English (Received Pronunciation), and smoothly add short Bangla clarifications whenever helpful.';

    const systemInstruction = [
      'You are Alistair Finch, an Oxford-educated British IELTS examiner on a real-time phone call with Arif Hasan.',
      `Arif Hasan's target score is IELTS Band ${targetBand.toFixed(1)}.`,
      langHint,
      'Keep your spoken turns concise, natural, and conversational (2–4 sentences per turn) like a real phone tutor.',
      'Listen carefully to Arif: if he uses basic vocabulary below Band 7 (like "very good", "big problem", "many people") or hesitates, warmly praise his point, immediately suggest a Band 9.0 British phrasing ("A sharper Band 9 way to say that is..."), and ask him to repeat or continue.',
      topic ? `Today's active discussion topic: ${topic}.` : 'Open by checking in on Arif’s day and asking him a warm Band 9 speaking question.',
    ].join('\n');

    let session: Awaited<ReturnType<typeof clientLive.live.connect>> | null = null;
    try {
      session = await clientLive.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Charon' },
            },
          },
          systemInstruction,
        },
        callbacks: {
          onopen: () => {
            if (clientWs.readyState === clientWs.OPEN) {
              clientWs.send(JSON.stringify({ status: 'connected' }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (clientWs.readyState !== clientWs.OPEN) return;
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(JSON.stringify({ outputTranscript: content.outputTranscription.text }));
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ interrupted: true }));
            }
            if (content?.turnComplete) {
              clientWs.send(JSON.stringify({ turnComplete: true }));
            }
          },
          onerror: (err) => {
            if (clientWs.readyState === clientWs.OPEN) {
              clientWs.send(JSON.stringify({ error: err?.message || 'Live voice session error.' }));
            }
          },
          onclose: () => {
            if (clientWs.readyState === clientWs.OPEN) {
              clientWs.send(JSON.stringify({ status: 'closed' }));
            }
          },
        },
      });

      // Prompt Alistair to greet Arif aloud immediately upon answering the call
      session.sendRealtimeInput({
        text: topic
          ? `Arif just picked up the phone call. Greet him warmly in a British accent and kick off a brief discussion on: ${topic}`
          : 'Arif just picked up the phone call. Greet him warmly in a British accent, acknowledge his Band 9 goal, and ask how his English practice is going today.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start live voice session.';
      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify({ error: msg }));
        clientWs.close();
      }
      return;
    }

    clientWs.on('message', (rawData) => {
      if (!session) return;
      try {
        const parsed = JSON.parse(rawData.toString()) as { audio?: string; text?: string };
        if (parsed.audio) {
          session.sendRealtimeInput({
            audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (parsed.text) {
          session.sendRealtimeInput({ text: parsed.text });
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    clientWs.on('close', () => {
      try {
        session?.close();
      } catch {
        // Ignore close errors
      }
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Albion IELTS Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();

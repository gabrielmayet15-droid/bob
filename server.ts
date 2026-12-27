import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  buildFallbackChatReply,
  type ChatContextPayload,
  type ChatHistoryItem,
} from './src/utils/bobChatFallback.ts';
import {
  fallbackNameFromEmail,
  sanitizeInferredName,
} from './src/utils/nameFromEmail.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';
const TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';

function isAiConfigured(): boolean {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  return Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
}

function getAiClient(): GoogleGenAI {
  if (!isAiConfigured()) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable Bob AI.'
    );
  }
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY!.trim(),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractCleanErrorMessage(err: unknown, fallbackContext: string): string {
  const raw = err instanceof Error ? err.message : '';
  if (raw.includes('GEMINI_API_KEY')) {
    return 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable Bob AI.';
  }
  if (raw.includes('UNAVAILABLE') || raw.includes('503') || raw.includes('high demand')) {
    return 'Bob’s AI service is briefly busy right now. Please try again in a moment.';
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return 'AI rate limit reached. Please wait a few seconds and try again.';
  }
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string } };
      if (parsed?.error?.message) return parsed.error.message;
    } catch {
      // fall through
    }
  }
  return raw || `Failed to ${fallbackContext}.`;
}

function handleAiError(res: Response, err: unknown, fallbackContext: string) {
  const raw = err instanceof Error ? err.message : '';
  const message = extractCleanErrorMessage(err, fallbackContext);
  const status = raw.includes('GEMINI_API_KEY')
    ? 503
    : raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')
      ? 429
      : raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand')
        ? 503
        : 500;
  res.status(status).json({ error: message });
}

async function generateWithRetry<T>(
  fn: (model: string, isFallback: boolean) => Promise<T>,
  maxRetries = 3
): Promise<T> {
  let lastErr: unknown;
  const chain: Array<{ model: string; isFallback: boolean }> = [
    { model: MODEL, isFallback: false },
    { model: FALLBACK_MODEL, isFallback: true },
    { model: MODEL, isFallback: false },
    { model: FALLBACK_MODEL, isFallback: true },
  ];

  for (let attempt = 0; attempt <= Math.min(maxRetries, chain.length - 1); attempt++) {
    const { model, isFallback } = chain[attempt];
    try {
      return await fn(model, isFallback);
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[Bob AI] attempt=${attempt} model=${model} err=${msg.slice(0, 220)}`);
      const isTransient =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('high demand') ||
        msg.includes('429') ||
        msg.includes('404') ||
        msg.includes('NOT_FOUND');
      if (!isTransient || attempt === Math.min(maxRetries, chain.length - 1)) {
        throw err;
      }
      const delayMs = 700 * Math.pow(1.6, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}

const AISLE_ENUM = [
  'Produce',
  'Bakery',
  'Meat & Fish',
  'Dairy',
  'Pantry',
  'Frozen',
  'Household',
  'Other',
];

async function parseIntentTranscriptWithConfidence(
  ai: GoogleGenAI,
  transcript: string
) {
  const response = await generateWithRetry((model, isFallback) =>
    ai.models.generateContent({
      model,
      contents:
        `Classify each item or task in this user utterance into pantry_add (things already bought/brought home), ` +
        `grocery_need (groceries the user needs to buy), or errand (non-grocery tasks like pharmacy prescription, post office parcel, dry cleaner, hardware store). ` +
        `Use a single clean Swiss place name (use "Migros" as the default grocery store unless Coop/Lidl/another store is named; "Amavita Apotheke" for prescriptions; "Die Post" for parcels; "Textilreinigung" for dry cleaning). ` +
        `Estimate realistic shelf_life_days silently for pantry_add items. ` +
        `Assign a calibrated confidence_score (0 to 100 integer) per item based on ambiguity, plus a brief rule_notes explanation of why that category and intent were chosen, and an overall_confidence + rule_checks summary.\n\nUtterance: "${transcript.trim()}"`,
      config: {
        ...(isFallback ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            overall_confidence: { type: Type.INTEGER },
            rule_checks: { type: Type.STRING },
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  kind: {
                    type: Type.STRING,
                    enum: ['pantry_add', 'grocery_need', 'errand'],
                  },
                  name: { type: Type.STRING },
                  quantity: { type: Type.NUMBER },
                  unit: { type: Type.STRING },
                  category: { type: Type.STRING, enum: AISLE_ENUM },
                  place: { type: Type.STRING },
                  timing: {
                    type: Type.STRING,
                    enum: ['today', 'this_week', 'anytime'],
                  },
                  estimated_price_chf: { type: Type.NUMBER },
                  shelf_life_days: { type: Type.INTEGER },
                  confidence_score: { type: Type.INTEGER },
                  rule_notes: { type: Type.STRING },
                },
                required: [
                  'kind',
                  'name',
                  'quantity',
                  'unit',
                  'category',
                  'place',
                  'timing',
                  'shelf_life_days',
                  'confidence_score',
                ],
              },
            },
          },
          required: ['overall_confidence', 'rule_checks', 'items'],
        },
      },
    })
  );

  return JSON.parse((response.text ?? '{"items":[]}').trim());
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, hasKey: isAiConfigured() });
  });

  // 1. Multimodal Swiss Receipt Parser + Confidence Grading + Silent Shelf-Life Estimator
  app.post('/api/ai/parse-receipt', async (req: Request, res: Response) => {
    try {
      const { imageBase64, mimeType } = req.body as {
        imageBase64?: string;
        mimeType?: string;
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Receipt image data is required.' });
        return;
      }

      const ai = getAiClient();
      const cleanedBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');

      const response = await generateWithRetry((model, isFallback) =>
        ai.models.generateContent({
          model,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: mimeType || 'image/jpeg',
                  data: cleanedBase64,
                },
              },
              {
                text:
                  'Parse this Swiss grocery or retail receipt (Migros, Coop, Lidl, Aldi, Denner, Pharmacy; DE/FR/EN line items; CHF prices). ' +
                  'Extract purchased items with normalized English/Swiss-friendly names, original receipt line text, numeric quantity, unit (pcs, g, kg, L, ml, pack, loaf), ' +
                  'supermarket aisle category (Produce, Bakery, Meat & Fish, Dairy, Pantry, Frozen, Household, Other), CHF price, realistic shelf_life_days for silent expiry tracking, ' +
                  'a calibrated confidence_score (0-100 integer) reflecting OCR & category certainty, and a short rule_notes note per item. ' +
                  'SKIP shopping bags (Tragtasche, Sac), bottle deposits (Depot, Pfand), loyalty points, and discount/Rabatt/Cumulus/Supercard lines, and summarize skipped items in rule_checks. ' +
                  'Detect store name and purchase date (YYYY-MM-DD).',
              },
            ],
          },
          config: {
            ...(isFallback ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                store: { type: Type.STRING, description: 'Detected store name, e.g. Migros, Coop, Lidl' },
                date: { type: Type.STRING, description: 'Detected receipt date in YYYY-MM-DD' },
                overall_confidence: { type: Type.INTEGER },
                rule_checks: { type: Type.STRING },
                items: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      original_text: { type: Type.STRING },
                      quantity: { type: Type.NUMBER },
                      unit: { type: Type.STRING },
                      category: { type: Type.STRING, enum: AISLE_ENUM },
                      price: { type: Type.NUMBER },
                      shelf_life_days: { type: Type.INTEGER },
                      confidence_score: { type: Type.INTEGER },
                      rule_notes: { type: Type.STRING },
                    },
                    required: [
                      'name',
                      'original_text',
                      'quantity',
                      'unit',
                      'category',
                      'price',
                      'shelf_life_days',
                      'confidence_score',
                    ],
                  },
                },
              },
              required: ['store', 'date', 'overall_confidence', 'rule_checks', 'items'],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      handleAiError(res, err, 'parse receipt');
    }
  });

  // 2. Voice / Natural Text Intent Parser + Rule Checking & Confidence Grading
  app.post('/api/ai/parse-intent', async (req: Request, res: Response) => {
    try {
      const { transcript } = req.body as { transcript?: string };
      if (!transcript || !transcript.trim()) {
        res.status(400).json({ error: 'Please say or type what happened.' });
        return;
      }

      const ai = getAiClient();
      const parsed = await parseIntentTranscriptWithConfidence(ai, transcript);
      res.json(parsed);
    } catch (err) {
      handleAiError(res, err, 'parse voice or text input');
    }
  });

  // 2b. Pre-recorded Audio Upload / Mic Recording Pipeline
  app.post('/api/ai/parse-audio', async (req: Request, res: Response) => {
    try {
      const { audioBase64, mimeType } = req.body as {
        audioBase64?: string;
        mimeType?: string;
      };

      if (!audioBase64 || typeof audioBase64 !== 'string') {
        res.status(400).json({ error: 'Audio recording data is required.' });
        return;
      }

      const ai = getAiClient();
      const cleanedBase64 = audioBase64.replace(/^data:[^;]+;base64,/, '');
      const cleanMime = mimeType || 'audio/webm';

      let transcript = '';
      try {
        const transcribeResp = await ai.models.generateContent({
          model: TRANSCRIBE_MODEL,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: cleanMime,
                  data: cleanedBase64,
                },
              },
              {
                text: 'Transcribe this audio accurately in its original spoken language (English, German, or French). Return only the transcript.',
              },
            ],
          },
        });
        transcript = (transcribeResp.text ?? '').trim();
      } catch (err) {
        console.warn('[Bob Audio] Transcribe model fallback to hydrogen:', err);
        const fallbackResp = await generateWithRetry((model) =>
          ai.models.generateContent({
            model,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: cleanMime,
                    data: cleanedBase64,
                  },
                },
                {
                  text: 'Transcribe this audio accurately in plain text.',
                },
              ],
            },
          })
        );
        transcript = (fallbackResp.text ?? '').trim();
      }

      if (!transcript) {
        res.status(422).json({
          error: 'Could not hear clear words in that audio clip. Please try speaking closer to the mic.',
        });
        return;
      }

      const parsed = await parseIntentTranscriptWithConfidence(ai, transcript);
      res.json({
        transcript,
        ...parsed,
      });
    } catch (err) {
      handleAiError(res, err, 'transcribe and sort audio');
    }
  });

  // 3. Cook Now — Pantry-first 3-Meal Generator
  app.post('/api/ai/cook-now', async (req: Request, res: Response) => {
    try {
      const { pantryItems, currentHour } = req.body as {
        pantryItems?: Array<{
          id: string;
          name: string;
          quantity: number;
          unit: string;
          category: string;
          daysAgo: number;
          daysLeft: number;
        }>;
        currentHour?: number;
      };

      if (!Array.isArray(pantryItems) || pantryItems.length === 0) {
        res.status(400).json({ error: 'Your pantry is empty—add items first.' });
        return;
      }

      const ai = getAiClient();
      const response = await generateWithRetry((model, isFallback) =>
        ai.models.generateContent({
          model,
          contents:
            `Suggest EXACTLY 3 distinct, realistic, appetizing home meals using primarily the pantry ingredients listed below, plus at most 2 basic staples (salt, pepper, cooking oil, butter, water) clearly flagged with is_staple: true. ` +
            `Strongly prioritize ingredients with daysLeft <= 2 or daysAgo >= 4 and explain why in why_now (e.g. "Uses chicken breast expiring tomorrow and ripe avocados"). ` +
            `For each meal, provide 3 to 5 clear, concise cooking steps. If a helpful optional or finishing ingredient is missing from the pantry (like fresh herbs, garlic, lemon, or cream), list it in missing_optional_items with store "Migros" or "Coop" and realistic Swiss CHF price so the user can tap "Add missing to errands". ` +
            `Current hour: ${currentHour ?? 18}:00.\n\nPantry inventory:\n${JSON.stringify(pantryItems)}`,
          config: {
            ...(isFallback ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                recipes: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      title: { type: Type.STRING },
                      time_minutes: { type: Type.INTEGER },
                      why_now: { type: Type.STRING },
                      ingredients: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            name: { type: Type.STRING },
                            amount: { type: Type.STRING },
                            is_staple: { type: Type.BOOLEAN },
                            pantry_item_id: { type: Type.STRING },
                            in_pantry: { type: Type.BOOLEAN },
                            expiry_note: { type: Type.STRING },
                          },
                          required: ['name', 'amount', 'is_staple', 'in_pantry'],
                        },
                      },
                      steps: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      missing_optional_items: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            name: { type: Type.STRING },
                            place: { type: Type.STRING },
                            category: { type: Type.STRING, enum: AISLE_ENUM },
                            price_chf: { type: Type.NUMBER },
                          },
                          required: ['name', 'place', 'category'],
                        },
                      },
                    },
                    required: [
                      'id',
                      'title',
                      'time_minutes',
                      'why_now',
                      'ingredients',
                      'steps',
                      'missing_optional_items',
                    ],
                  },
                },
              },
              required: ['recipes'],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{"recipes":[]}').trim());
      res.json(parsed);
    } catch (err) {
      handleAiError(res, err, 'generate meals');
    }
  });

  // 4. Smart Trip Batching & Gentle Suggestion
  app.post('/api/ai/trip-plan', async (req: Request, res: Response) => {
    try {
      const { errands, pantryItems } = req.body as {
        errands?: Array<{
          title: string;
          place: string;
          timing: string;
          checked: boolean;
        }>;
        pantryItems?: Array<{
          name: string;
          quantity: number;
          unit: string;
          daysLeft: number;
        }>;
      };

      const ai = getAiClient();
      const response = await generateWithRetry((model, isFallback) =>
        ai.models.generateContent({
          model,
          contents:
            `You are Bob, a calm, friendly errand & pantry brain in Switzerland. ` +
            `Group the open errands into an efficient trip order (put non-perishable errands like post office, dry cleaner, pharmacy before grocery stores so cold items stay fresh). ` +
            `Write a short summary (e.g. "Die Post + Amavita Apotheke + Migros · ~40 min"), a warm single-sentence batch_nudge ("While you're at Migros, you could also..."), ` +
            `and optionally one gentle pantry suggestion if something is running low.\n\nOpen errands:\n${JSON.stringify(errands ?? [])}\n\nPantry:\n${JSON.stringify(pantryItems ?? [])}`,
          config: {
            ...(isFallback ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summary: { type: Type.STRING },
                estimated_minutes: { type: Type.INTEGER },
                stops: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      place: { type: Type.STRING },
                      item_count: { type: Type.INTEGER },
                      reason: { type: Type.STRING },
                    },
                    required: ['place', 'item_count', 'reason'],
                  },
                },
                batch_nudge: { type: Type.STRING },
              },
              required: ['summary', 'estimated_minutes', 'stops'],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      handleAiError(res, err, 'plan today trip');
    }
  });

  // 5. Ask Bob — Universal AI Chatbot (Answers every question in the universe + optional kitchen/errand awareness)
  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    try {
      const { messages, context } = req.body as {
        messages?: ChatHistoryItem[];
        context?: ChatContextPayload | null;
      };

      const sanitizedMessages = Array.isArray(messages)
        ? messages.filter(
            (m): m is ChatHistoryItem =>
              Boolean(m) &&
              (m.role === 'user' || m.role === 'assistant') &&
              typeof m.text === 'string' &&
              m.text.trim().length > 0
          )
        : [];

      if (sanitizedMessages.length === 0) {
        res.status(400).json({ error: 'Please type a message for Bob.' });
        return;
      }

      if (!isAiConfigured()) {
        res.json({
          reply: buildFallbackChatReply(sanitizedMessages, context),
          source: 'fallback',
        });
        return;
      }

      const ai = getAiClient();
      const formattedHistory = sanitizedMessages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.text }],
      }));

      const contextNote = context
        ? `\n\nOptional live household context (use ONLY if relevant to what the user asks):\nPantry: ${JSON.stringify(context.pantry ?? [])}\nOpen Errands: ${JSON.stringify(context.errands ?? [])}`
        : '';

      try {
        const response = await generateWithRetry((model) =>
          ai.models.generateContent({
            model,
            contents: formattedHistory,
            config: {
              systemInstruction:
                `You are Bob — a brilliant, warm, friendly AI assistant capable of answering EVERY single question in the whole universe (science, cosmos, history, coding, math, philosophy, language, travel, cooking, Swiss everyday life, and more). ` +
                `Speak clearly, concisely, and helpfully with clean structure (short paragraphs or crisp bullet points where useful). Never pretend to run external actions you didn't perform.` +
                contextNote,
            },
          })
        );

        const reply = (response.text ?? '').trim();
        if (reply) {
          res.json({ reply, source: 'gemini' });
          return;
        }
      } catch (aiErr) {
        console.warn('[Bob AI Chat] Gemini unavailable, using fallback:', aiErr);
      }

      res.json({
        reply: buildFallbackChatReply(sanitizedMessages, context),
        source: 'fallback',
      });
    } catch (err) {
      handleAiError(res, err, 'answer question');
    }
  });

  // 6. Infer default household member name from email address using Bob AI
  app.post('/api/ai/infer-name', async (req: Request, res: Response) => {
    try {
      const { email, displayName } = req.body as {
        email?: string;
        displayName?: string;
      };

      const cleanEmail = typeof email === 'string' ? email.trim() : '';
      const cleanDisplayName = typeof displayName === 'string' ? displayName.trim() : '';

      if (!cleanEmail && !cleanDisplayName) {
        res.status(400).json({ error: 'Email or displayName is required.' });
        return;
      }

      const fallback = fallbackNameFromEmail(cleanEmail, cleanDisplayName);
      if (!isAiConfigured()) {
        res.json({ name: fallback, source: 'fallback' });
        return;
      }

      try {
        const ai = getAiClient();
        const response = await generateWithRetry((model) =>
          ai.models.generateContent({
            model,
            contents: [
              `Email address: "${cleanEmail}"`,
              cleanDisplayName ? `Display name: "${cleanDisplayName}"` : '',
            ]
              .filter(Boolean)
              .join('\n'),
            config: {
              systemInstruction:
                'You extract a person’s friendly default first name (or short display name, 1-2 words max) from their email address. ' +
                'Examples: "gabriel.martin@gmail.com" -> "Gabriel", "g.martin@ethz.ch" -> "G. Martin", "lukas94@bluewin.ch" -> "Lukas", "annamaria@gmx.ch" -> "Anna-Maria", "info@studio.ch" -> "Studio". ' +
                'Return JSON with a single field "name". Never return an email address.',
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                },
                required: ['name'],
              },
            },
          })
        );

        const parsed = JSON.parse((response.text ?? '{}').trim()) as { name?: string };
        const name = sanitizeInferredName(parsed.name, fallback);
        res.json({ name, source: 'gemini' });
        return;
      } catch (aiErr) {
        console.warn('[Bob AI Infer Name] Gemini unavailable, using fallback:', aiErr);
      }

      res.json({ name: fallback, source: 'fallback' });
    } catch (err) {
      handleAiError(res, err, 'infer default name');
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bob server listening on http://localhost:${PORT}`);
  });
}

createApp();

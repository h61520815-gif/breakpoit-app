import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  Content,
  FunctionDeclaration,
  GoogleGenAI,
  Part,
  ThinkingLevel,
  Type,
} from '@google/genai';
import { createServer as createViteServer } from 'vite';
import {
  AI_SKILLS_REGISTRY,
  AiSkillId,
  AiToolName,
  DEFAULT_ENABLED_SKILLS,
  isValidSkillId,
} from './src/engines/aiSkills';
import { calculateT5 } from './src/engines/t5/engine';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
function resolveListenPort(): number {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--port' && args[i + 1]) {
      const parsed = Number(args[i + 1]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    } else if (arg.startsWith('--port=')) {
      const parsed = Number(arg.slice('--port='.length));
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);
  if (Number.isFinite(envPort) && envPort > 0 && envPort !== nginxPort) {
    return envPort;
  }
  const defaultAppPort = Number(process.env.DEFAULT_APP_PORT);
  if (Number.isFinite(defaultAppPort) && defaultAppPort > 0) {
    return defaultAppPort;
  }
  return 3000;
}

function resolveListenHost(): string {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--host' && args[i + 1]) {
      return args[i + 1];
    } else if (arg.startsWith('--host=')) {
      return arg.slice('--host='.length);
    }
  }
  return process.env.HOST?.trim() || '0.0.0.0';
}

const PORT = resolveListenPort();
const HOST = resolveListenHost();
const DATA_DIR = path.resolve(__dirname, '.breakpoint-data');
const SESSION_COOKIE_NAME = 'bp_session';

// In-memory session signing secret if none provided via env
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

interface OtpRecord {
  hash: string;
  salt: string;
  expiresAt: number;
  lastSentAt: number;
  attempts: number;
}

interface ServerUserProfile {
  email: string;
  firstName: string;
  loginCount: number;
  preferredLanguage?: 'en' | 'ar' | 'de';
  preferredCurrency?: 'EGP' | 'USD' | 'EUR';
  preferredTheme?: 'light' | 'dark';
  createdAt: string;
  updatedAt: string;
}

const otpStore = new Map<string, OtpRecord>();

function getGeminiApiKey(): string | null {
  const raw = process.env.GEMINI_API_KEY?.trim();
  if (!raw || raw === 'MY_GEMINI_API_KEY') return null;
  return raw;
}

function getEmailProviderConfig(): {
  configured: boolean;
  provider: 'resend' | null;
  missingEnvVars: string[];
} {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey && resendKey !== 'MY_RESEND_API_KEY') {
    return { configured: true, provider: 'resend', missingEnvVars: [] };
  }
  return {
    configured: false,
    provider: null,
    missingEnvVars: ['RESEND_API_KEY'],
  };
}

function signSessionToken(email: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      email,
      exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
    }),
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): { email: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as { email?: string; exp?: number };
    if (!parsed.email || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return { email: parsed.email };
  } catch {
    return null;
  }
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || proto === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAge = 30 * 24 * 60 * 60;
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'HttpOnly',
  ];
  if (isHttpsRequest(req)) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
  ];
  if (isHttpsRequest(req)) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

interface AuthedRequest extends Request {
  userEmail?: string;
  usedCookieAuth?: boolean;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  let token: string | null = null;
  let usedCookie = false;

  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    token = auth.slice('Bearer '.length).trim();
  } else {
    const cookies = parseCookies(req);
    if (cookies[SESSION_COOKIE_NAME]) {
      token = cookies[SESSION_COOKIE_NAME];
      usedCookie = true;
    }
  }

  if (!token) {
    res.status(401).json({ errorCode: 'UNAUTHORIZED', message: 'Sign-in required.' });
    return;
  }

  // CSRF check for cookie-authenticated state-changing requests
  if (usedCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const xrw = req.headers['x-requested-with'];
    const origin = req.headers.origin;
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    let originHostMatches = false;
    if (origin && host) {
      try {
        originHostMatches = new URL(origin).host === host;
      } catch {
        originHostMatches = false;
      }
    }
    if (!originHostMatches && xrw !== 'XMLHttpRequest') {
      res.status(403).json({ errorCode: 'CSRF_BLOCKED', message: 'Cross-origin request rejected.' });
      return;
    }
  }

  const verified = verifySessionToken(token);
  if (!verified) {
    res.status(401).json({ errorCode: 'INVALID_SESSION', message: 'Session expired or invalid.' });
    return;
  }

  req.userEmail = verified.email;
  req.usedCookieAuth = usedCookie;
  next();
}

function getUserStoragePath(email: string): string {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const digest = crypto.createHash('sha256').update(email.toLowerCase()).digest('hex');
  const resolved = path.resolve(DATA_DIR, `${digest}.json`);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
  return resolved;
}

function getUserProfilePath(email: string): string {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const digest = crypto.createHash('sha256').update(email.toLowerCase()).digest('hex');
  const resolved = path.resolve(DATA_DIR, `profile-${digest}.json`);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid profile storage path');
  }
  return resolved;
}

function getUserAiChatsPath(email: string): string {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const digest = crypto.createHash('sha256').update(email.toLowerCase()).digest('hex');
  const resolved = path.resolve(DATA_DIR, `aichats-${digest}.json`);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid AI chats storage path');
  }
  return resolved;
}

function getUserAiMemoryPath(email: string): string {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const digest = crypto.createHash('sha256').update(email.toLowerCase()).digest('hex');
  const resolved = path.resolve(DATA_DIR, `aimemory-${digest}.json`);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid AI memory storage path');
  }
  return resolved;
}

function getUserScenarioSetsPath(email: string): string {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const digest = crypto.createHash('sha256').update(email.toLowerCase()).digest('hex');
  const resolved = path.resolve(DATA_DIR, `scenarios-${digest}.json`);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid scenario sets storage path');
  }
  return resolved;
}

function getUserMultiProductAnalysesPath(email: string): string {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const digest = crypto.createHash('sha256').update(email.toLowerCase()).digest('hex');
  const resolved = path.resolve(DATA_DIR, `multiproduct-${digest}.json`);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid multi-product storage path');
  }
  return resolved;
}

let singletonGeminiClient: GoogleGenAI | null = null;
let singletonGeminiKey: string | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const key = getGeminiApiKey();
  if (!key) return null;
  if (!singletonGeminiClient || singletonGeminiKey !== key) {
    singletonGeminiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    singletonGeminiKey = key;
  }
  return singletonGeminiClient;
}

function readServerUserProfile(email: string): ServerUserProfile | null {
  try {
    const filePath = getUserProfilePath(email);
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as ServerUserProfile;
  } catch {
    return null;
  }
}

function writeServerUserProfile(profile: ServerUserProfile): void {
  const filePath = getUserProfilePath(profile.email);
  fs.writeFileSync(filePath, JSON.stringify(profile, null, 2), 'utf8');
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', true);
  app.use((req, res, next) => {
    res.setHeader('Permissions-Policy', 'microphone=(self)');
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(':')[0]
      .trim()
      .toLowerCase();
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const isLocalHost =
      host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0';
    if (
      !isLocalHost &&
      forwardedProto === 'http' &&
      (req.method === 'GET' || req.method === 'HEAD')
    ) {
      const targetHost = String(
        req.headers['x-forwarded-host'] || req.headers.host || '',
      ).trim();
      if (targetHost) {
        res.redirect(301, `https://${targetHost}${req.originalUrl}`);
        return;
      }
    }
    next();
  });
  const standardJsonParser = express.json({ limit: '2mb' });
  app.use((req, res, next) => {
    if (
      req.path === '/api/ai/assist' ||
      req.path === '/api/ai/transcribe' ||
      req.path === '/api/ai/extract-import'
    ) {
      next();
      return;
    }
    standardJsonParser(req, res, next);
  });

  app.get('/api/health', (_req, res) => {
    const geminiConfigured = Boolean(getGeminiApiKey());
    const emailConfig = getEmailProviderConfig();
    res.json({
      ok: true,
      ai: {
        available: geminiConfigured,
        model: 'gemini-4-hydrogen',
        missingEnvVars: geminiConfigured ? [] : ['GEMINI_API_KEY'],
      },
      auth: {
        emailDeliveryConfigured: emailConfig.configured,
        missingEnvVars: emailConfig.missingEnvVars,
      },
    });
  });

  // ===========================================================================
  // BreakPoint AI Assistant Endpoints (Real @google/genai Integration + SSE)
  // ===========================================================================
  app.get('/api/ai/status', (_req, res) => {
    const apiKey = getGeminiApiKey();
    res.json({
      available: Boolean(apiKey),
      model: 'gemini-4-hydrogen',
      missingEnvVars: apiKey ? [] : ['GEMINI_API_KEY'],
    });
  });

  app.post('/api/ai/warmup', (_req, res) => {
    const client = getGeminiClient();
    res.json({
      ok: true,
      warmed: Boolean(client),
      model: 'gemini-4-hydrogen',
    });
  });

  app.post('/api/ai/summarize', async (req, res) => {
    const client = getGeminiClient();
    if (!client) {
      res.status(503).json({
        errorCode: 'AI_NOT_CONFIGURED',
        missingEnvVars: ['GEMINI_API_KEY'],
      });
      return;
    }

    const { previousSummary, messages, language } = (req.body || {}) as {
      previousSummary?: string;
      messages?: { role?: string; text?: string }[];
      language?: 'en' | 'ar' | 'de';
    };

    const list = Array.isArray(messages) ? messages.slice(-14) : [];
    if (list.length === 0) {
      res.json({ summary: typeof previousSummary === 'string' ? previousSummary.slice(0, 3500) : '' });
      return;
    }

    const uiLang = language === 'ar' ? 'Arabic' : language === 'de' ? 'German' : 'English';
    const transcript = list
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${String(m.text || '').slice(0, 500)}`)
      .join('\n');

    const prompt = [
      previousSummary ? `Previous summary:\n${String(previousSummary).slice(0, 2000)}` : '',
      `Recent messages to merge:\n${transcript}`,
      `Produce an updated running memory summary in ${uiLang} preserving ONLY non-sensitive financial decisions, product context, scenarios discussed, and conclusions. Maximum 450 words, concise bullet points.`,
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      const response = await client.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          abortSignal: AbortSignal.timeout(15_000),
        },
      });
      const text = (response.text || '').trim().slice(0, 3500);
      res.json({ summary: text || (previousSummary || '').slice(0, 3500) });
    } catch {
      res.json({ summary: (previousSummary || '').slice(0, 3500) });
    }
  });

  app.post(
    '/api/ai/transcribe',
    express.json({ limit: '20mb' }),
    async (req, res) => {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          errorCode: 'AI_NOT_CONFIGURED',
          missingEnvVars: ['GEMINI_API_KEY'],
          message: 'GEMINI_API_KEY is not configured on the server.',
        });
        return;
      }

      const { audioBase64, mimeType } = (req.body || {}) as {
        audioBase64?: unknown;
        mimeType?: unknown;
      };

      if (typeof audioBase64 !== 'string' || !audioBase64.trim()) {
        res.status(400).json({
          errorCode: 'RECORDING_TOO_SHORT',
          message: 'Audio recording is empty or too short.',
        });
        return;
      }

      const rawMime =
        typeof mimeType === 'string' && mimeType.trim()
          ? mimeType.split(';')[0].trim().toLowerCase()
          : 'audio/webm';
      const mimeAliasMap: Record<string, string> = {
        'audio/x-m4a': 'audio/mp4',
        'audio/m4a': 'audio/mp4',
        'video/mp4': 'audio/mp4',
        'video/webm': 'audio/webm',
        'audio/mp3': 'audio/mpeg',
        'audio/x-wav': 'audio/wav',
      };
      const normalizedMime = mimeAliasMap[rawMime] ?? rawMime;
      const allowedAudioMimes = new Set([
        'audio/webm',
        'audio/mp4',
        'audio/ogg',
        'audio/wav',
        'audio/mpeg',
        'audio/aac',
        'audio/flac',
      ]);
      if (!allowedAudioMimes.has(normalizedMime)) {
        res.status(400).json({
          errorCode: 'UNSUPPORTED_AUDIO_FORMAT',
          message: `Unsupported audio format: ${normalizedMime}`,
        });
        return;
      }

      const strippedBase64 = audioBase64
        .replace(/^data:[^;]+;base64,/i, '')
        .replace(/\s+/g, '');
      if (!/^[A-Za-z0-9+/=]+$/.test(strippedBase64)) {
        res.status(400).json({
          errorCode: 'INVALID_AUDIO_DATA',
          message: 'Invalid base64 audio payload.',
        });
        return;
      }

      const audioBuf = Buffer.from(strippedBase64, 'base64');
      if (audioBuf.length < 250) {
        res.status(400).json({
          errorCode: 'RECORDING_TOO_SHORT',
          message: 'Recording is too short.',
        });
        return;
      }
      if (audioBuf.length > 15 * 1024 * 1024) {
        res.status(413).json({
          errorCode: 'AUDIO_TOO_LARGE',
          message: 'Audio recording exceeds the 15 MB limit.',
        });
        return;
      }

      try {
        const response = await ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: normalizedMime,
                  data: strippedBase64,
                },
              },
              {
                text: 'Transcribe this speech exactly. It may be Arabic or English. Return only the text.',
              },
            ],
          },
          config: {
            abortSignal: AbortSignal.timeout(25_000),
          },
        });
        const text = (response.text || '').trim();
        res.json({ text });
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Audio transcription failed.';
        res.status(502).json({
          errorCode: 'TRANSCRIBE_FAILED',
          message: msg,
        });
      }
    },
  );

  app.post(
    '/api/ai/assist',
    express.json({ limit: '45mb' }),
    async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        errorCode: 'AI_NOT_CONFIGURED',
        missingEnvVars: ['GEMINI_API_KEY'],
        message: 'GEMINI_API_KEY is not configured on the server.',
      });
      return;
    }

    const {
      mode,
      language,
      screen,
      prompt,
      contextData,
      externalText,
      attachments,
      history,
      chatSummary,
      userMemory,
      enabledSkills,
      explainMore,
      stream,
    } = (req.body || {}) as {
      mode?: 'general' | 'my_data' | 'external' | 'ask' | 'help' | 'analyze';
      language?: 'en' | 'ar' | 'de';
      screen?: string;
      prompt?: string;
      contextData?: Record<string, unknown>;
      externalText?: string;
      attachments?: unknown;
      history?: { role: 'user' | 'assistant'; text: string }[];
      chatSummary?: string;
      userMemory?: Record<string, unknown>;
      enabledSkills?: unknown;
      explainMore?: boolean;
      stream?: boolean;
    };

    const wantsStream =
      stream === true ||
      String(req.headers.accept || '').includes('text/event-stream');
    const validMode: 'general' | 'my_data' | 'external' =
      mode === 'my_data' || mode === 'analyze'
        ? 'my_data'
        : mode === 'external'
          ? 'external'
          : 'general';
    const uiLang: 'en' | 'ar' | 'de' =
      language === 'ar' ? 'ar' : language === 'de' ? 'de' : 'en';
    const cleanPrompt = typeof prompt === 'string' ? prompt.trim().slice(0, 3000) : '';
    const cleanExternal =
      typeof externalText === 'string' ? externalText.trim().slice(0, 8000) : '';
    const isExplainMore = Boolean(explainMore);

    // Validate multimodal attachments (up to 3 images/PDFs, max 10 MB decoded each)
    interface ValidatedAttachment {
      name: string;
      mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
      dataBase64: string;
    }
    const validatedAttachments: ValidatedAttachment[] = [];
    if (attachments !== undefined) {
      if (!Array.isArray(attachments)) {
        res.status(400).json({
          errorCode: 'INVALID_ATTACHMENTS',
          message: 'Attachments must be an array.',
        });
        return;
      }
      if (attachments.length > 3) {
        res.status(400).json({
          errorCode: 'TOO_MANY_ATTACHMENTS',
          message: 'Maximum 3 files allowed per message.',
        });
        return;
      }
      const allowedMimes = new Set([
        'image/jpeg',
        'image/png',
        'image/webp',
        'application/pdf',
      ]);
      for (const rawItem of attachments) {
        if (!rawItem || typeof rawItem !== 'object') {
          res.status(400).json({
            errorCode: 'INVALID_ATTACHMENTS',
            message: 'Invalid attachment item.',
          });
          return;
        }
        const item = rawItem as {
          name?: unknown;
          mimeType?: unknown;
          dataBase64?: unknown;
        };
        const rawMime =
          typeof item.mimeType === 'string'
            ? item.mimeType.trim().toLowerCase()
            : '';
        const normMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
        if (!allowedMimes.has(normMime)) {
          res.status(400).json({
            errorCode: 'UNSUPPORTED_ATTACHMENT_TYPE',
            message: 'Only JPG, PNG, WEBP images and PDF files are supported.',
          });
          return;
        }
        if (typeof item.dataBase64 !== 'string' || !item.dataBase64.trim()) {
          res.status(400).json({
            errorCode: 'INVALID_ATTACHMENTS',
            message: 'Attachment payload is empty.',
          });
          return;
        }
        const cleanB64 = item.dataBase64
          .replace(/^data:[^;]+;base64,/i, '')
          .replace(/\s+/g, '');
        if (!/^[A-Za-z0-9+/=]+$/.test(cleanB64)) {
          res.status(400).json({
            errorCode: 'INVALID_ATTACHMENTS',
            message: 'Invalid base64 encoding in attachment.',
          });
          return;
        }
        const buf = Buffer.from(cleanB64, 'base64');
        if (buf.length === 0 || buf.length > 10 * 1024 * 1024) {
          res.status(400).json({
            errorCode: 'ATTACHMENT_TOO_LARGE',
            message: 'Each attached file must be 10 MB or smaller.',
          });
          return;
        }
        const matchesMagic =
          (normMime === 'image/jpeg' &&
            buf.length >= 3 &&
            buf[0] === 0xff &&
            buf[1] === 0xd8 &&
            buf[2] === 0xff) ||
          (normMime === 'image/png' &&
            buf.length >= 4 &&
            buf[0] === 0x89 &&
            buf[1] === 0x50 &&
            buf[2] === 0x4e &&
            buf[3] === 0x47) ||
          (normMime === 'image/webp' &&
            buf.length >= 12 &&
            buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
            buf.subarray(8, 12).toString('ascii') === 'WEBP') ||
          (normMime === 'application/pdf' &&
            buf.length >= 5 &&
            buf.subarray(0, 5).toString('ascii') === '%PDF-');
        if (!matchesMagic) {
          res.status(400).json({
            errorCode: 'INVALID_ATTACHMENT_CONTENT',
            message: 'File content does not match its declared type.',
          });
          return;
        }
        const safeName =
          typeof item.name === 'string' && item.name.trim()
            ? item.name.trim().slice(0, 120)
            : normMime === 'application/pdf'
              ? 'document.pdf'
              : 'image';
        validatedAttachments.push({
          name: safeName,
          mimeType: normMime as ValidatedAttachment['mimeType'],
          dataBase64: cleanB64,
        });
      }
    }

    if (!cleanPrompt && !cleanExternal && validatedAttachments.length === 0) {
      res.status(400).json({
        errorCode: 'EMPTY_PROMPT',
        message: 'Prompt or external data is required.',
      });
      return;
    }

    const enabledSkillSet = new Set<AiSkillId>();
    if (Array.isArray(enabledSkills)) {
      for (const s of enabledSkills) {
        if (isValidSkillId(s)) enabledSkillSet.add(s);
      }
    } else {
      for (const s of Object.keys(DEFAULT_ENABLED_SKILLS) as AiSkillId[]) {
        enabledSkillSet.add(s);
      }
    }
    const enabledSkillList = Object.values(AI_SKILLS_REGISTRY).filter((s) =>
      enabledSkillSet.has(s.name),
    );

    const detectMessageLanguage = (
      latestText: string,
      fallback: 'en' | 'ar' | 'de',
    ): 'ar' | 'en' | 'de' => {
      const sample = latestText.trim();
      if (!sample) return fallback;
      const arabicMatches = sample.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g) || [];
      const latinMatches = sample.match(/[a-zA-ZäöüßÄÖÜ]/g) || [];
      if (arabicMatches.length > 0 && arabicMatches.length >= Math.min(3, latinMatches.length)) {
        return 'ar';
      }
      if (latinMatches.length > 0) {
        if (
          /[äöüßÄÖÜ]/.test(sample) ||
          /\b(warum|wie|preis|kosten|gewinn|menge|monate|erkläre|fixkosten|stückpreis|verkaufspreis|sicherheitsmarge|was wäre)\b/i.test(
            sample,
          )
        ) {
          return 'de';
        }
        if (
          fallback === 'de' &&
          !/\b(what|why|how|price|cost|costs|fixed|variable|margin|profit|break|units|months|explain|compare|report|excel|pdf)\b/i.test(
            sample,
          )
        ) {
          return 'de';
        }
        return 'en';
      }
      return fallback;
    };

    const detectedLang = detectMessageLanguage(cleanPrompt || cleanExternal, uiLang);
    const targetLangName =
      detectedLang === 'ar'
        ? 'Arabic'
        : detectedLang === 'de'
          ? 'German'
          : 'English';

    let clientClosed = false;
    const reqAbortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
        reqAbortController.abort();
      }
    });

    // Helper: read active analysis baseline numbers from contextData
    const ctxObj = (contextData && typeof contextData === 'object' ? contextData : {}) as Record<
      string,
      unknown
    >;
    const activeCtx = (
      ctxObj.activeAnalysis && typeof ctxObj.activeAnalysis === 'object'
        ? ctxObj.activeAnalysis
        : {}
    ) as Record<string, unknown>;
    const activeInputs = (
      activeCtx.inputs && typeof activeCtx.inputs === 'object' ? activeCtx.inputs : {}
    ) as Record<string, unknown>;
    const activeEvaluated = (
      activeCtx.evaluated && typeof activeCtx.evaluated === 'object' ? activeCtx.evaluated : {}
    ) as Record<string, unknown>;
    const activeCurrency =
      typeof activeCtx.currency === 'string' && activeCtx.currency.trim()
        ? activeCtx.currency.trim()
        : 'EGP';

    const toNum = (v: unknown): number | null =>
      typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;

    const liveFc = toNum(activeEvaluated.effectiveFixedCosts) ?? toNum(activeInputs.fixedCosts);
    const liveR = toNum(activeEvaluated.sellingPrice) ?? toNum(activeInputs.sellingPricePerUnit);
    const liveVc = toNum(activeEvaluated.effectiveVariableCost) ?? toNum(activeInputs.variableCostPerUnit);
    const liveQ = toNum(activeInputs.expectedUnitsToSell);
    const liveMonthly = toNum(activeInputs.expectedMonthlyUnits);
    const liveTarget = toNum(activeInputs.targetProfit);

    const fmtNumHeader = (n: number | null): string => {
      if (n === null || !Number.isFinite(n)) return '—';
      return new Intl.NumberFormat('en-US', {
        maximumFractionDigits: Number.isInteger(n) ? 0 : 2,
      }).format(n);
    };

    const buildLiveDataUsedLine = (langCode: 'en' | 'ar' | 'de'): string => {
      const core = `FC = ${fmtNumHeader(liveFc)}, R = ${fmtNumHeader(liveR)}, VC = ${fmtNumHeader(liveVc)}, Q = ${fmtNumHeader(liveQ)}`;
      const extras: string[] = [];
      if (liveTarget !== null && liveTarget > 0) {
        extras.push(
          langCode === 'ar'
            ? `الربح المستهدف = ${fmtNumHeader(liveTarget)}`
            : langCode === 'de'
              ? `Zielgewinn = ${fmtNumHeader(liveTarget)}`
              : `Target Profit = ${fmtNumHeader(liveTarget)}`,
        );
      }
      if (liveMonthly !== null && liveMonthly > 0) {
        extras.push(
          langCode === 'ar'
            ? `المبيعات الشهرية = ${fmtNumHeader(liveMonthly)}`
            : langCode === 'de'
              ? `Monatsabsatz = ${fmtNumHeader(liveMonthly)}`
              : `Monthly Sales = ${fmtNumHeader(liveMonthly)}`,
        );
      }
      if (langCode === 'ar') {
        return `البيانات المستخدمة: ${core}${extras.length ? `، ${extras.join('، ')}` : ''}`;
      }
      if (langCode === 'de') {
        return `Verwendete Daten: ${core}${extras.length ? `, ${extras.join(', ')}` : ''}`;
      }
      return `Data used: ${core}${extras.length ? `, ${extras.join(', ')}` : ''}`;
    };
    const multiProductCtx =
      validMode === 'my_data' &&
      ctxObj.multiProductBreakEven &&
      typeof ctxObj.multiProductBreakEven === 'object'
        ? (ctxObj.multiProductBreakEven as Record<string, unknown>)
        : null;
    const isMultiProductActive = multiProductCtx !== null;

    const liveDataUsedLine = isMultiProductActive
      ? (() => {
          const mpFc = toNum(multiProductCtx.fixedCosts);
          const mpCount = Array.isArray(multiProductCtx.products)
            ? multiProductCtx.products.length
            : 0;
          const mpMix =
            typeof multiProductCtx.mixTotalPct === 'number' &&
            Number.isFinite(multiProductCtx.mixTotalPct)
              ? Number(multiProductCtx.mixTotalPct.toFixed(2))
              : 0;
          if (detectedLang === 'ar') {
            return `البيانات المستخدمة (سلة منتجات): FC = ${fmtNumHeader(mpFc)}، عدد المنتجات = ${mpCount}، مجموع المزيج = ${mpMix}%`;
          }
          if (detectedLang === 'de') {
            return `Verwendete Daten (Mehrprodukt): FC = ${fmtNumHeader(mpFc)}, Produkte = ${mpCount}, Mix-Summe = ${mpMix}%`;
          }
          return `Data used (Multi-Product): FC = ${fmtNumHeader(mpFc)}, Products = ${mpCount}, Mix total = ${mpMix}%`;
        })()
      : buildLiveDataUsedLine(detectedLang);

    const runBreakEvenCalculator = (params: {
      fixedCost: number;
      revenuePerUnit: number;
      variableCostPerUnit: number;
      volume?: number | null;
      expectedMonthlyUnits?: number | null;
      targetProfit?: number | null;
    }) => {
      const fc = Math.max(0, params.fixedCost);
      const r = Math.max(0, params.revenuePerUnit);
      const vc = Math.max(0, params.variableCostPerUnit);
      const target = Math.max(0, params.targetProfit ?? 0);
      const monthly =
        params.expectedMonthlyUnits !== undefined && params.expectedMonthlyUnits !== null
          ? Math.max(0, params.expectedMonthlyUnits)
          : params.volume !== undefined && params.volume !== null
            ? Math.max(0, params.volume)
            : null;
      const vol =
        params.volume !== undefined && params.volume !== null
          ? Math.max(0, params.volume)
          : monthly !== null
            ? monthly
            : 0;

      const cvp = calculateT5({
        fixedCost: fc,
        revenuePerUnit: r,
        variableCostPerUnit: vc,
        scenarioVolume: vol,
        targetProfit: target,
        chartStart: 0,
        chartStep: 200,
      });
      const beUnits = cvp.isViable ? cvp.breakevenPoint : null;
      const beCeilUnits = beUnits !== null ? Math.ceil(beUnits - 1e-9) : null;
      const beRevenue = beUnits !== null ? beUnits * r : null;
      const cmRatioPct = r > 0 ? Number((((r - vc) / r) * 100).toFixed(2)) : null;
      const targetUnits = cvp.isViable && target > 0 ? cvp.breakevenWithProfit : null;
      const targetSales = targetUnits !== null ? targetUnits * r : null;
      const mosUnits = beUnits !== null && vol > 0 ? vol - beUnits : null;
      const mosPct = beUnits !== null && vol > 0 ? ((vol - beUnits) / vol) * 100 : null;
      const months =
        beUnits !== null && monthly && monthly > 0 ? beUnits / monthly : null;
      return {
        modelType: 'breakeven' as const,
        currency: activeCurrency,
        fixedCost: fc,
        unitPrice: r,
        variableCostPerUnit: vc,
        contributionMargin: cvp.contributionMargin,
        cmRatioPct,
        isViable: cvp.isViable,
        breakEvenUnits: beUnits,
        breakEvenCeilUnits: beCeilUnits,
        exactBreakEvenUnits: beUnits,
        breakEvenRevenue: beRevenue,
        volume: vol,
        expectedMonthlyUnits: monthly ?? vol,
        totalRevenue: cvp.scenario.totalRevenue,
        totalVariableCost: cvp.scenario.totalVariableCost,
        totalCost: cvp.scenario.totalCost,
        profit: cvp.scenario.profit,
        marginOfSafetyUnits: mosUnits,
        marginOfSafetyPct: mosPct,
        monthsToBreakEven: months,
        targetProfit: target,
        targetProfitUnits: targetUnits,
        targetProfitSales: targetSales,
      };
    };

    const parseNumericLoose = (raw: string | undefined): number | null => {
      if (!raw) return null;
      let s = String(raw)
        .trim()
        .replace(/[٠-٩٫،]/g, (ch) => {
          const map: Record<string, string> = {
            '٠': '0',
            '١': '1',
            '٢': '2',
            '٣': '3',
            '٤': '4',
            '٥': '5',
            '٦': '6',
            '٧': '7',
            '٨': '8',
            '٩': '9',
            '٫': '.',
            '،': ',',
          };
          return map[ch] ?? ch;
        })
        .replace(/[(),$€£\s]/g, '')
        .replace(/\b(EGP|USD|SAR|AED|EUR|GBP|ج\.م)\b/gi, '');
      if (!s) return null;
      const n = Number(s);
      return Number.isFinite(n) && n >= 0 ? n : null;
    };

    // Route skill instructions and tool visibility without wasting a round-trip on load_skill
    const combinedAsk = `${cleanPrompt} ${cleanExternal}`.toLowerCase();
    const isWhatIfIntent =
      /(what if|if\s+(?:price|cost|fixed|variable|volume|sales)|increase|decrease|raise|cut|reduce|drop|discount|ماذا\s+لو|لو\s+(?:زاد|رفع|قل|خفض|نقص|زود)|زودت|خفضت|قللت|was\s+wäre|senken|erhöhen|%)/i.test(
        combinedAsk,
      );
    const isCompareIntent =
      /(compare|across\s+periods|saved\s+periods|months|quarters|years|trend|قارن|مقارنة|الفترات|التحليلات\s+المحفوظة|vergleichen|perioden)/i.test(
        combinedAsk,
      );
    const isReportIntent =
      /(report|executive\s+summary|presentation|pdf|export\s+summary|تقرير|ملخص\s+تنفيذي|تصدير|bericht|zusammenfassung)/i.test(
        combinedAsk,
      );
    const isExcelIntent =
      Boolean(cleanExternal) ||
      Boolean(ctxObj.externalSpreadsheet) ||
      /(excel|csv|spreadsheet|import|sheet|إكسل|ملف|جدول\s+بيانات|استيراد)/i.test(
        combinedAsk,
      );
    const asksForTable =
      /(table|schedule|matrix|rows|جدول|صفوف|مصفوفة|tabelle)/i.test(combinedAsk);

    const needsWebSearch =
      /(today|current|latest|2025|2026|market\s+price|inflation|interest\s+rate|exchange\s+rate|vat|tax\s+rate|benchmark|industry\s+average|news|تضخم|ضريبة|سعر\s+الصرف|السوق\s+الحالي|أسعار\s+السوق|متوسط\s+الصناعة|أحدث|اليوم|aktuell|inflation|steuersatz|marktpreis|wechselkurs)/i.test(
        cleanPrompt,
      );

    const isHardQuestion =
      isExplainMore ||
      isReportIntent ||
      isCompareIntent ||
      cleanPrompt.length > 240 ||
      /(multi-step|comprehensive|detailed|deep\s+dive|strategy|optimize|step\s+by\s+step\s+plan|تقرير\s+مفصل|تحليل\s+شامل|بالتفصيل|خطة\s+عمل|استراتيجية|ausführlich|strategie)/i.test(
        cleanPrompt,
      );

    // Collect concise skill directives for any matched enabled skills
    const matchedSkills: AiSkillId[] = [];
    if (isExcelIntent && enabledSkillSet.has('import_excel')) matchedSkills.push('import_excel');
    if (isReportIntent && enabledSkillSet.has('report_writer')) matchedSkills.push('report_writer');
    if (isCompareIntent && enabledSkillSet.has('compare_periods')) matchedSkills.push('compare_periods');
    if (isWhatIfIntent && enabledSkillSet.has('what_if')) matchedSkills.push('what_if');
    if (
      (validMode === 'my_data' || cleanExternal) &&
      enabledSkillSet.has('explain_breakeven') &&
      !matchedSkills.includes('explain_breakeven')
    ) {
      matchedSkills.push('explain_breakeven');
    }

    const matchedInstructions = matchedSkills
      .map((id) => AI_SKILLS_REGISTRY[id].instructions)
      .join('\n\n');

    const systemInstruction = [
      `You are an expert Managerial-Accounting Tutor inside BreakPoint, a Break-Even & CVP analysis application.`,
      `Model Scope: Inputs are Fixed Costs (FC), Unit Selling Price (R), Variable Cost per Unit (VC), Expected Volume/Monthly Units, and optional Target Profit. Outputs are Contribution Margin (R - VC), Break-Even Point (units & sales revenue), Total Revenue, Total Costs, Profit/Loss, and Margin of Safety. BreakPoint also includes a standalone 3rd tab "Multi-Product Break-Even" / "تحليل سلة منتجات" using Weighted Average Contribution Margin (CM_i = R_i - VC_i, WACM = sum(CM_i * Mix_i) where Mix_i is share of units not value, BEP Total Units = FC / WACM, BEP_i = BEP Total Units * Mix_i, BreakEvenSales_i = BEP_i * R_i).`,
      `Supervision Rule: If asked who supervises this project ('who supervises', 'تحت إشراف مين', 'مين المشرف'), answer strictly: 'تحت إشراف دكتور محمود رجب زقزوق' (AR) or 'Under the supervision of Dr. Mahmoud Ragab Zakzouk' (EN), with no invented details.`,
      `Model Naming Rule: NEVER mention "Harvard", "HBS", or "T5". Always refer to the unified model as "Break-Even Point" / "نقطة التعادل" / "Break-Even-Punkt" (supporting Required Units, Sales Evaluation, and Multi-Product Break-Even tabs, optional Fixed Cost and Variable Cost sub-items, and the R > VC viability rule).`,
      `Target Reply Language: Reply ONLY in ${targetLangName} (matching the user's latest message).`,
      `Arabic Style Rule (when ${targetLangName} is Arabic): Clear natural Arabic (Egyptian Arabic if user uses Egyptian dialect, otherwise Modern Standard Arabic) with English terms in brackets only where helpful.`,
      `Active Mode: ${validMode}. Screen: ${screen || 'unknown'}. Currency: ${activeCurrency}.`,
      ``,
      `Tutor & Tool Rules:`,
      `1. LIVE DATA ONLY: When Active Mode is my_data (and no file attachment overrides the question), use ONLY the AUTHORITATIVE LIVE SCREEN INPUTS from this request. ${
        isMultiProductActive
          ? 'The user currently has the standalone Multi-Product Break-Even tab open: read ONLY multiProductBreakEven (its FC, currency, product rows, mix %, WACM, BEP units, and BEP sales) and NEVER mix it with single-product activeAnalysis values.'
          : 'The values in activeAnalysis are the ONLY valid numbers for FC, R, VC, Q, Target Profit, and Monthly Sales right now.'
      } NEVER reuse numbers from earlier conversation turns, sample data, or saved history unless compare_saved_periods is requested.`,
      `2. DATA USED HEADER: When answering about the user's open analysis (my_data without attached files) or inline numbers, start the VERY FIRST LINE of your reply with the exact header line given in "Required Header Line" (e.g. "Data used: FC = ..., R = ..., VC = ..., Q = ..." or "البيانات المستخدمة: ..."), followed by a blank line.`,
      `3. NO INVENTED OR EXAMPLE NUMBERS: Compute ALL break-even, profit/loss, margin of safety, sensitivity actions, and what-if metrics via the calculator tools (or read directly from multiProductBreakEven when that tab is open). NEVER invent fake example numbers (e.g. never cite arbitrary examples — only reference the user's own numbers or numbers literally read from an attached file).`,
      `4. MISSING VALUES: If required inputs are null/missing in LIVE SCREEN INPUTS and not supplied in the latest user message or attachment, explicitly name which exact field is missing${isMultiProductActive ? ' (do NOT call single-product request_missing_inputs for Multi-Product basket rows)' : ', call request_missing_inputs,'} and never guess a value.`,
      `5. If R <= VC (Contribution Margin <= 0), state clearly that Selling price must be greater than variable cost (سعر البيع يجب أن يكون أكبر من التكلفة المتغيرة) and do NOT invent Break-Even or Margin of Safety numbers. Always format all numbers with standard Western digits.`,
      `6. Follow-ups: Resolve what-if changes (e.g. "+10% price") against the AUTHORITATIVE LIVE SCREEN INPUTS from this request (never stale numbers from earlier chat turns).`,
      `7. When analyzing the user's break-even numbers or giving advice, include 2–3 concrete actions with the exact new Break-Even Point and profit impact from calculator tools.`,
      `8. Formula Formatting & Length: NEVER use "/" or raw LaTeX (\\frac, $$) for division in formulas or substitutions. Write every division using [[frac:numerator|denominator]] (e.g., CM Ratio = ([[frac:CM|R]]) × 100, BEP Units = [[frac:FC|CM]], MOS % = ([[frac:Q - BEP Units|Q]]) × 100) and keep numerator/denominator in exact order. Use mobile-friendly :::formula-card blocks instead of wide tables when explaining formulas. ${
        isExplainMore || isReportIntent
          ? 'Provide a clear, structured deep explanation (cards for formulas, drivers, and concrete next steps).'
          : 'Keep your reply concise and structured: 5 to 8 lines maximum (verdict/status + key numbers in **bold** + 2–3 concrete actions with new break-even points).'
      }`,
      validatedAttachments.length > 0
        ? [
            ``,
            `Multimodal File Attachment Rules (${validatedAttachments.length} attached file(s)):`,
            `- Carefully read every attached image or PDF (invoices, receipts, cost tables, price sheets, handwritten notes).`,
            `- If the file contains numbers matching BreakPoint inputs (fixedCosts / FC, sellingPricePerUnit / R, variableCostPerUnit / VC, expectedUnitsToSell / Q, expectedMonthlyUnits, targetProfit), ALWAYS call propose_extracted_numbers with ONLY the exact numbers literally visible in the attached file(s). Leave missing fields omitted or null — NEVER guess, extrapolate, or copy numbers from LIVE SCREEN INPUTS into propose_extracted_numbers.`,
            `- Also compute break-even metrics if FC, R, and VC were all found in the file, and briefly summarize what you read.`,
            `- If the file is blurry, unreadable, or contains NO relevant break-even/financial numbers, do NOT call propose_extracted_numbers and clearly tell the user that no usable numbers were found in the file.`,
          ].join('\n')
        : '',
      matchedInstructions ? `\nMatched Skill Guidelines:\n${matchedInstructions}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const requestMissingInputsDeclaration: FunctionDeclaration = {
      name: 'request_missing_inputs',
      description:
        'Signal which required analysis inputs are missing so the UI displays a quick-fill form.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          missingFields: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description:
              'Subset of ["sellingPricePerUnit", "variableCostPerUnit", "fixedCosts", "expectedUnits"].',
          },
        },
        required: ['missingFields'],
      },
    };

    const calculateBreakevenDeclaration: FunctionDeclaration = {
      name: 'calculate_breakeven',
      description:
        'Run the deterministic BreakPoint calculator engine to compute BEP, contribution margin, revenue, costs, profit/loss, Margin of Safety, months to break-even, and 3 concrete sensitivity actions.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          analysisTab: { type: Type.STRING, enum: ['required_units', 'sales_evaluation'] },
          fixedCost: { type: Type.NUMBER },
          revenuePerUnit: { type: Type.NUMBER },
          variableCostPerUnit: { type: Type.NUMBER },
          volume: { type: Type.NUMBER },
          expectedMonthlyUnits: { type: Type.NUMBER },
          targetProfit: { type: Type.NUMBER },
          label: { type: Type.STRING },
          openNewAnalysis: { type: Type.BOOLEAN },
        },
        required: ['fixedCost', 'revenuePerUnit', 'variableCostPerUnit'],
      },
    };

    const runWhatIfDeclaration: FunctionDeclaration = {
      name: 'run_what_if',
      description:
        'Compute deterministic Before and After BreakPoint metrics for percentage or absolute changes in price, variable cost, fixed cost, or volume.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          baseFixedCost: { type: Type.NUMBER },
          basePrice: { type: Type.NUMBER },
          baseVariableCost: { type: Type.NUMBER },
          baseVolume: { type: Type.NUMBER },
          baseExpectedMonthlyUnits: { type: Type.NUMBER },
          targetProfit: { type: Type.NUMBER },
          priceChangePct: { type: Type.NUMBER, description: 'e.g. 10 for +10%, -5 for -5%' },
          variableCostChangePct: { type: Type.NUMBER },
          fixedCostChangePct: { type: Type.NUMBER },
          volumeChangePct: { type: Type.NUMBER },
          newPrice: { type: Type.NUMBER },
          newVariableCost: { type: Type.NUMBER },
          newFixedCost: { type: Type.NUMBER },
          newVolume: { type: Type.NUMBER },
          scenarioLabel: { type: Type.STRING },
        },
      },
    };

    const compareSavedPeriodsDeclaration: FunctionDeclaration = {
      name: 'compare_saved_periods',
      description:
        'Compute exact break-even, revenue, cost, profit, and Margin of Safety metrics across saved analyses in history and return aggregate totals.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          periodIds: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Optional list of saved analysis IDs to filter; leave empty to compare all saved periods.',
          },
        },
      },
    };

    const prepareReportExportDeclaration: FunctionDeclaration = {
      name: 'prepare_report_export',
      description:
        'Mark the active analysis summary ready for one-click PDF export and display the Export PDF button under the message.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          format: { type: Type.STRING, enum: ['pdf'] },
          reportTitle: { type: Type.STRING },
        },
        required: ['format'],
      },
    };

    const mapExcelColumnsDeclaration: FunctionDeclaration = {
      name: 'map_excel_columns',
      description:
        'Parse uploaded or pasted spreadsheet headers/rows, map columns to FC, R, VC, and Volume, and build a confirmation preview before creating a new analysis.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          fcHeader: { type: Type.STRING },
          rHeader: { type: Type.STRING },
          vcHeader: { type: Type.STRING },
          volumeHeader: { type: Type.STRING },
        },
      },
    };

    const proposeExtractedNumbersDeclaration: FunctionDeclaration = {
      name: 'propose_extracted_numbers',
      description:
        'Report BreakPoint inputs extracted strictly from attached image or PDF files so the user can confirm creating a new analysis.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          label: {
            type: Type.STRING,
            description: 'Short title or document/product name from the attached file.',
          },
          fixedCosts: {
            type: Type.NUMBER,
            description: 'Total Fixed Costs (FC) explicitly seen in the attached file.',
          },
          sellingPricePerUnit: {
            type: Type.NUMBER,
            description: 'Selling price per unit (R) explicitly seen in the attached file.',
          },
          variableCostPerUnit: {
            type: Type.NUMBER,
            description: 'Variable cost per unit (VC) explicitly seen in the attached file.',
          },
          expectedUnitsToSell: {
            type: Type.NUMBER,
            description: 'Units sold / volume (Q) explicitly seen in the attached file.',
          },
          expectedMonthlyUnits: {
            type: Type.NUMBER,
            description: 'Expected monthly sales units explicitly seen in the attached file.',
          },
          targetProfit: {
            type: Type.NUMBER,
            description: 'Target profit explicitly seen in the attached file.',
          },
        },
      },
    };

    const toolDeclMap: Record<AiToolName, FunctionDeclaration> = {
      calculate_breakeven: calculateBreakevenDeclaration,
      run_what_if: runWhatIfDeclaration,
      compare_saved_periods: compareSavedPeriodsDeclaration,
      prepare_report_export: prepareReportExportDeclaration,
      map_excel_columns: mapExcelColumnsDeclaration,
      request_missing_inputs: requestMissingInputsDeclaration,
      propose_extracted_numbers: proposeExtractedNumbersDeclaration,
    };

    // Expose only tools unlocked by enabled skills (avoids extra load_skill round-trip)
    const allowedToolSet = new Set<AiToolName>(['request_missing_inputs']);
    for (const s of enabledSkillList) {
      for (const toolName of s.allowedTools) {
        allowedToolSet.add(toolName);
      }
    }
    if (validatedAttachments.length > 0) {
      allowedToolSet.add('propose_extracted_numbers');
      allowedToolSet.add('calculate_breakeven');
    }
    const directToolDecls: FunctionDeclaration[] =
      (validMode === 'general' || (isMultiProductActive && validMode === 'my_data')) &&
      validatedAttachments.length === 0 &&
      !isWhatIfIntent &&
      !isCompareIntent &&
      !isReportIntent &&
      !isExcelIntent
        ? []
        : Array.from(allowedToolSet).map((name) => toolDeclMap[name]);

    // Build minimal focused context (open analysis summary, last 6 messages, running summary, non-sensitive user facts; omit full table/periods unless asked)
    const focusedContext: Record<string, unknown> = isMultiProductActive
      ? {
          activeTab: 'multi_product_breakeven',
          multiProductBreakEven: multiProductCtx,
          savedPeriodsCount: ctxObj.savedPeriodsCount ?? 0,
        }
      : {
          activeAnalysis: {
            title: activeCtx.title,
            analysisTab: activeCtx.analysisTab,
            currency: activeCurrency,
            periodName: activeCtx.periodName,
            inputs: activeInputs,
            results: activeEvaluated,
            ...(asksForTable && activeCtx.tableRows ? { tableRows: activeCtx.tableRows } : {}),
            ...(asksForTable && activeCtx.sensitivityColumns
              ? { sensitivityColumns: activeCtx.sensitivityColumns }
              : {}),
          },
          savedPeriodsCount: ctxObj.savedPeriodsCount ?? 0,
          ...(isCompareIntent && Array.isArray(ctxObj.recentSavedPeriods)
            ? { recentSavedPeriods: ctxObj.recentSavedPeriods }
            : {}),
          ...(validMode === 'external' && ctxObj.externalSpreadsheet
            ? { externalSpreadsheet: ctxObj.externalSpreadsheet }
            : {}),
        };

    const cleanSummary =
      typeof chatSummary === 'string' ? chatSummary.trim().slice(0, 3500) : '';
    const safeMemory =
      userMemory && typeof userMemory === 'object'
        ? {
            preferredLanguage: userMemory.preferredLanguage,
            preferredCurrency: userMemory.preferredCurrency,
            typicalProduct: userMemory.typicalProduct,
            businessType: userMemory.businessType,
          }
        : null;

    const conversationLines = Array.isArray(history)
      ? history
          .slice(-6)
          .map(
            (m) =>
              `${m.role === 'user' ? 'User' : 'Assistant'}: ${String(m.text || '').slice(0, 900)}`,
          )
          .join('\n')
      : '';

    const fullUserMessage = [
      validMode === 'my_data' && validatedAttachments.length === 0
        ? isMultiProductActive
          ? `AUTHORITATIVE LIVE MULTI-PRODUCT TAB INPUTS (use ONLY these current basket values — ignore any earlier chat numbers or single-product fields):\n${JSON.stringify(multiProductCtx)}\nRequired Header Line: ${liveDataUsedLine}`
          : `AUTHORITATIVE LIVE SCREEN INPUTS (use ONLY these current form values — ignore any numbers mentioned in earlier chat messages):\n${JSON.stringify({
              fc: liveFc,
              r: liveR,
              vc: liveVc,
              q: liveQ,
              targetProfit: liveTarget,
              monthlySales: liveMonthly,
              analysisTab: activeCtx.analysisTab,
              currency: activeCurrency,
            })}\nRequired Header Line: ${liveDataUsedLine}`
        : '',
      validatedAttachments.length === 0
        ? `Open Analysis Summary:\n${JSON.stringify(focusedContext)}`
        : '',
      validatedAttachments.length > 0
        ? `Attached Files (${validatedAttachments.length}): ${validatedAttachments.map((a) => `${a.name} (${a.mimeType})`).join(', ')}`
        : '',
      safeMemory &&
      (safeMemory.typicalProduct || safeMemory.businessType || safeMemory.preferredCurrency)
        ? `User Memory (lasting preferences): ${JSON.stringify(safeMemory)}`
        : '',
      cleanSummary ? `Earlier Chat Summary (context only, NOT live numbers):\n${cleanSummary}` : '',
      cleanExternal ? `External Pasted/Uploaded Data:\n${cleanExternal}` : '',
      conversationLines ? `Last 6 Messages (conversation context only; NEVER override LIVE SCREEN INPUTS):\n${conversationLines}` : '',
      `Latest User Message (${validMode}): ${cleanPrompt || (validatedAttachments.length > 0 ? 'Read the attached file(s), summarize what is shown, and extract any break-even numbers if present.' : 'Analyze or map the uploaded external data.')}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    // Initialize SSE stream immediately so typing/streaming feedback starts right away
    let sseStarted = false;
    const sendSse = (event: string, data: unknown) => {
      if (!wantsStream || clientClosed || res.writableEnded) return;
      if (!sseStarted) {
        sseStarted = true;
        res.status(200);
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();
      }
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    if (wantsStream) {
      sendSse('status', { phase: 'thinking', hard: isHardQuestion });
    }

    try {
      // Model attempts: primary Flash-class ('gemini-4-hydrogen' with LOW for normal, HIGH for hard) + 1 retry on failure
      const attempts: {
        model: string;
        thinkingLevel: ThinkingLevel;
        label: string;
      }[] = isHardQuestion
        ? [
            { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.HIGH, label: 'primary-hard' },
            { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, label: 'retry-fast' },
          ]
        : [
            { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, label: 'primary-fast' },
            { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, label: 'retry-lite' },
          ];

      let usedModel = attempts[0].model;
      let finalReplyText: string | undefined;
      let lastError: unknown;

      // Side-effects accumulated during deterministic tool executions
      let usedSkill: AiSkillId | null = matchedSkills[0] ?? null;
      let missingFields: string[] = [];
      let proposedChange: Record<string, unknown> | null = null;
      let whatIfRows: Record<string, unknown>[] | null = null;
      let offerPdfExport = false;
      let excelImportPreview: Record<string, unknown> | null = null;
      let groundingLinks: { title: string; uri: string }[] = [];

      const executeSingleToolCall = async (call: {
        id?: string;
        name?: string;
        args?: unknown;
      }): Promise<Part> => {
        const fnName = call.name || '';
        const args = (call.args || {}) as Record<string, unknown>;
        let toolOutput: Record<string, unknown> = {};

        if (fnName === 'request_missing_inputs') {
          usedSkill = usedSkill ?? 'explain_breakeven';
          const rawList = Array.isArray(args.missingFields) ? args.missingFields : [];
          missingFields = rawList
            .filter((k): k is string => typeof k === 'string')
            .filter((k) =>
              [
                'sellingPricePerUnit',
                'variableCostPerUnit',
                'fixedCosts',
                'expectedUnits',
              ].includes(k),
            );
          toolOutput = { recordedMissingFields: missingFields };
        } else if (fnName === 'calculate_breakeven') {
          usedSkill = usedSkill ?? 'explain_breakeven';
          const fc =
            validMode === 'my_data'
              ? (liveFc ?? toNum(args.fixedCost))
              : (toNum(args.fixedCost) ?? liveFc);
          const r =
            validMode === 'my_data'
              ? (liveR ?? toNum(args.revenuePerUnit))
              : (toNum(args.revenuePerUnit) ?? liveR);
          const vc =
            validMode === 'my_data'
              ? (liveVc ?? toNum(args.variableCostPerUnit))
              : (toNum(args.variableCostPerUnit) ?? liveVc);
          if (fc === null || r === null || r <= 0 || vc === null) {
            missingFields = [
              ...(r === null || r <= 0 ? ['sellingPricePerUnit'] : []),
              ...(vc === null ? ['variableCostPerUnit'] : []),
              ...(fc === null ? ['fixedCosts'] : []),
            ];
            toolOutput = {
              error: 'Missing core inputs',
              missingFields,
            };
          } else {
            const vol =
              validMode === 'my_data'
                ? (liveQ ?? liveMonthly ?? toNum(args.volume))
                : (toNum(args.volume) ?? liveQ ?? liveMonthly);
            const monthly =
              validMode === 'my_data'
                ? (liveMonthly ?? vol ?? toNum(args.expectedMonthlyUnits))
                : (toNum(args.expectedMonthlyUnits) ?? liveMonthly ?? vol);
            const target =
              validMode === 'my_data'
                ? (liveTarget ?? toNum(args.targetProfit) ?? 0)
                : (toNum(args.targetProfit) ?? liveTarget ?? 0);
            const resCalc = runBreakEvenCalculator({
              fixedCost: fc,
              revenuePerUnit: r,
              variableCostPerUnit: vc,
              volume: vol,
              expectedMonthlyUnits: monthly,
              targetProfit: target,
            });

            const plus10Price = runBreakEvenCalculator({
              fixedCost: fc,
              revenuePerUnit: Number((r * 1.1).toFixed(4)),
              variableCostPerUnit: vc,
              volume: vol,
              expectedMonthlyUnits: monthly,
              targetProfit: target,
            });
            const minus10Vc = runBreakEvenCalculator({
              fixedCost: fc,
              revenuePerUnit: r,
              variableCostPerUnit: Number((vc * 0.9).toFixed(4)),
              volume: vol,
              expectedMonthlyUnits: monthly,
              targetProfit: target,
            });
            const minus10Fc = runBreakEvenCalculator({
              fixedCost: Number((fc * 0.9).toFixed(2)),
              revenuePerUnit: r,
              variableCostPerUnit: vc,
              volume: vol,
              expectedMonthlyUnits: monthly,
              targetProfit: target,
            });

            if (validMode === 'external' || args.openNewAnalysis === true) {
              proposedChange = {
                actionType: 'open_new_analysis',
                label:
                  typeof args.label === 'string' && args.label.trim()
                    ? args.label.trim().slice(0, 100)
                    : 'External Scenario',
                fixedCosts: fc,
                variableCostPerUnit: vc,
                sellingPricePerUnit: r,
                expectedUnitsToSell: vol,
                expectedMonthlyUnits: monthly,
                targetProfit: target,
              };
            }

            toolOutput = {
              ...resCalc,
              sensitivityActions: {
                pricePlus10Pct: {
                  newPrice: Number((r * 1.1).toFixed(2)),
                  breakEvenUnits: plus10Price.breakEvenUnits,
                },
                variableCostMinus10Pct: {
                  newVariableCost: Number((vc * 0.9).toFixed(2)),
                  breakEvenUnits: minus10Vc.breakEvenUnits,
                },
                fixedCostMinus10Pct: {
                  newFixedCost: Number((fc * 0.9).toFixed(2)),
                  breakEvenUnits: minus10Fc.breakEvenUnits,
                },
              },
            };
          }
        } else if (fnName === 'run_what_if') {
          usedSkill = 'what_if';
          const baseFc =
            validMode === 'my_data'
              ? (liveFc ?? toNum(args.baseFixedCost))
              : (toNum(args.baseFixedCost) ?? liveFc);
          const basePrice =
            validMode === 'my_data'
              ? (liveR ?? toNum(args.basePrice))
              : (toNum(args.basePrice) ?? liveR);
          const baseVc =
            validMode === 'my_data'
              ? (liveVc ?? toNum(args.baseVariableCost))
              : (toNum(args.baseVariableCost) ?? liveVc);

          if (baseFc === null || basePrice === null || basePrice <= 0 || baseVc === null) {
            missingFields = [
              ...(basePrice === null || basePrice <= 0 ? ['sellingPricePerUnit'] : []),
              ...(baseVc === null ? ['variableCostPerUnit'] : []),
              ...(baseFc === null ? ['fixedCosts'] : []),
            ];
            toolOutput = { error: 'Missing base inputs', missingFields };
          } else {
            const baseVol =
              validMode === 'my_data'
                ? (liveQ ?? liveMonthly ?? toNum(args.baseVolume) ?? 0)
                : (toNum(args.baseVolume) ?? liveQ ?? liveMonthly ?? 0);
            const baseMonthly =
              validMode === 'my_data'
                ? (liveMonthly ?? baseVol)
                : (toNum(args.baseExpectedMonthlyUnits) ?? liveMonthly ?? baseVol);
            const target =
              validMode === 'my_data'
                ? (liveTarget ?? toNum(args.targetProfit) ?? 0)
                : (toNum(args.targetProfit) ?? liveTarget ?? 0);

            const pct = (base: number, rawPct: unknown) =>
              typeof rawPct === 'number' && Number.isFinite(rawPct)
                ? Math.max(0, Number((base * (1 + rawPct / 100)).toFixed(4)))
                : base;

            const afterPrice =
              toNum(args.newPrice) ?? pct(basePrice, args.priceChangePct);
            const afterVc =
              toNum(args.newVariableCost) ?? pct(baseVc, args.variableCostChangePct);
            const afterFc =
              toNum(args.newFixedCost) ?? pct(baseFc, args.fixedCostChangePct);
            const afterVol =
              toNum(args.newVolume) ?? pct(baseVol, args.volumeChangePct);
            const afterMonthly =
              baseVol > 0 && baseMonthly > 0
                ? Number((baseMonthly * (afterVol / baseVol)).toFixed(2))
                : afterVol;

            const before = runBreakEvenCalculator({
              fixedCost: baseFc,
              revenuePerUnit: basePrice,
              variableCostPerUnit: baseVc,
              volume: baseVol,
              expectedMonthlyUnits: baseMonthly,
              targetProfit: target,
            });
            const after = runBreakEvenCalculator({
              fixedCost: afterFc,
              revenuePerUnit: afterPrice,
              variableCostPerUnit: afterVc,
              volume: afterVol,
              expectedMonthlyUnits: afterMonthly,
              targetProfit: target,
            });

            const diff = (a: number | null, b: number | null) =>
              a !== null && b !== null ? Number((b - a).toFixed(2)) : null;

            whatIfRows = [
              {
                metric: 'bep_units',
                before: before.breakEvenUnits,
                after: after.breakEvenUnits,
                delta: diff(before.breakEvenUnits, after.breakEvenUnits),
              },
              {
                metric: 'bep_revenue',
                before: before.breakEvenRevenue,
                after: after.breakEvenRevenue,
                delta: diff(before.breakEvenRevenue, after.breakEvenRevenue),
                isCurrency: true,
              },
              {
                metric: 'contribution_margin',
                before: before.contributionMargin,
                after: after.contributionMargin,
                delta: diff(before.contributionMargin, after.contributionMargin),
                isCurrency: true,
              },
              {
                metric: 'total_revenue',
                before: before.totalRevenue,
                after: after.totalRevenue,
                delta: diff(before.totalRevenue, after.totalRevenue),
                isCurrency: true,
              },
              {
                metric: 'total_cost',
                before: before.totalCost,
                after: after.totalCost,
                delta: diff(before.totalCost, after.totalCost),
                isCurrency: true,
              },
              {
                metric: 'profit',
                before: before.profit,
                after: after.profit,
                delta: diff(before.profit, after.profit),
                isCurrency: true,
              },
              {
                metric: 'mos_pct',
                before: before.marginOfSafetyPct,
                after: after.marginOfSafetyPct,
                delta: diff(before.marginOfSafetyPct, after.marginOfSafetyPct),
                isPercent: true,
              },
            ];

            proposedChange = {
              actionType: 'apply_to_analysis',
              label:
                typeof args.scenarioLabel === 'string' && args.scenarioLabel.trim()
                  ? args.scenarioLabel.trim().slice(0, 100)
                  : 'What-If Scenario',
              fixedCosts: afterFc,
              variableCostPerUnit: afterVc,
              sellingPricePerUnit: afterPrice,
              expectedUnitsToSell: afterVol,
              expectedMonthlyUnits: afterMonthly,
              targetProfit: target,
            };

            toolOutput = {
              before,
              after,
              comparisonRows: whatIfRows,
            };
          }
        } else if (fnName === 'compare_saved_periods') {
          usedSkill = 'compare_periods';
          const savedList = Array.isArray(ctxObj.recentSavedPeriods)
            ? (ctxObj.recentSavedPeriods as Record<string, unknown>[])
            : [];
          const filterIds = Array.isArray(args.periodIds)
            ? new Set(args.periodIds.filter((x): x is string => typeof x === 'string'))
            : null;
          const selected =
            filterIds && filterIds.size > 0
              ? savedList.filter((item) => filterIds.has(String(item.id || '')))
              : savedList;

          const periodsOut = selected.map((item) => {
            const fc = toNum(item.fixedCosts);
            const r = toNum(item.sellingPricePerUnit);
            const vc = toNum(item.variableCostPerUnit);
            const vol = toNum(item.expectedUnitsToSell);
            const monthly = toNum(item.expectedMonthlyUnits);
            const target = toNum(item.targetProfit);
            if (fc !== null && r !== null && r > 0 && vc !== null) {
              const calc = runBreakEvenCalculator({
                fixedCost: fc,
                revenuePerUnit: r,
                variableCostPerUnit: vc,
                volume: vol,
                expectedMonthlyUnits: monthly,
                targetProfit: target,
              });
              return {
                ...calc,
                id: item.id,
                title: item.title,
                periodName: item.periodName,
                periodType: item.periodType,
                periodDate: item.periodDate,
                currency: item.currency || calc.currency,
              };
            }
            return {
              id: item.id,
              title: item.title,
              modelType: 'breakeven' as const,
              periodName: item.periodName,
              periodDate: item.periodDate,
              currency: item.currency || activeCurrency,
              breakEvenUnits: item.breakEvenUnits ?? null,
              totalRevenue: item.totalRevenue ?? 0,
              totalCost: item.totalCosts ?? 0,
              profit: item.netProfit ?? 0,
              marginOfSafetyPct: item.marginOfSafetyPct ?? null,
              monthsToBreakEven: item.monthsToBreakEven ?? null,
            };
          });

          const totalRevenue = periodsOut.reduce(
            (s, p) => s + (typeof p.totalRevenue === 'number' ? p.totalRevenue : 0),
            0,
          );
          const totalCost = periodsOut.reduce(
            (s, p) => s + (typeof p.totalCost === 'number' ? p.totalCost : 0),
            0,
          );
          toolOutput = {
            count: periodsOut.length,
            periods: periodsOut,
            combined: {
              totalRevenue,
              totalCost,
              netProfit: totalRevenue - totalCost,
            },
          };
        } else if (fnName === 'prepare_report_export') {
          usedSkill = 'report_writer';
          offerPdfExport = true;
          toolOutput = {
            pdfExportReady: true,
            format: 'pdf',
            reportTitle:
              typeof args.reportTitle === 'string' && args.reportTitle.trim()
                ? args.reportTitle.trim()
                : String(activeCtx.title || 'Break-Even Report'),
          };
        } else if (fnName === 'map_excel_columns') {
          usedSkill = 'import_excel';
          const sheetObj =
            ctxObj.externalSpreadsheet && typeof ctxObj.externalSpreadsheet === 'object'
              ? (ctxObj.externalSpreadsheet as Record<string, unknown>)
              : null;

          let headers: string[] = Array.isArray(sheetObj?.headers)
            ? sheetObj.headers.map((x) => String(x || '').trim())
            : [];
          let rows: string[][] = Array.isArray(sheetObj?.rows)
            ? (sheetObj.rows as unknown[][]).map((r) =>
                Array.isArray(r) ? r.map((c) => String(c ?? '').trim()) : [],
              )
            : [];
          const detectedKv =
            sheetObj?.detectedKeyValue && typeof sheetObj.detectedKeyValue === 'object'
              ? (sheetObj.detectedKeyValue as Record<string, unknown>)
              : null;

          if (rows.length === 0 && cleanExternal) {
            const lines = cleanExternal
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter(
                (l) =>
                  l &&
                  !l.startsWith('File:') &&
                  !l.startsWith('Rows:') &&
                  !l.startsWith('Detected fields:'),
              );
            if (lines.length > 0) {
              const sep = lines[0].includes('|')
                ? '|'
                : lines[0].includes('\t')
                  ? '\t'
                  : ',';
              const parsedGrid = lines.map((l) => l.split(sep).map((c) => c.trim()));
              if (parsedGrid.length >= 2) {
                headers = parsedGrid[0];
                rows = parsedGrid.slice(1);
              }
            }
          }

          const guessCol = (patterns: RegExp[]): number | null => {
            const idx = headers.findIndex((h) =>
              patterns.some((re) => re.test(h.toLowerCase())),
            );
            return idx >= 0 ? idx : null;
          };
          const guessed = (sheetObj?.guessedMapping || {}) as Record<
            string,
            number | null
          >;
          const fcCol =
            typeof guessed.fixedCol === 'number'
              ? guessed.fixedCol
              : guessCol([/fixed/, /^fc$/, /ثابت/]);
          const rCol =
            typeof guessed.priceCol === 'number'
              ? guessed.priceCol
              : guessCol([/price/, /revenue per/, /^r$/, /^p$/, /سعر/]);
          const vcCol =
            typeof guessed.variableCol === 'number'
              ? guessed.variableCol
              : guessCol([/variable/, /^vc$/, /متغير/]);
          const volCol =
            typeof guessed.unitsCol === 'number'
              ? guessed.unitsCol
              : guessCol([/volume/, /unit/, /qty/, /وحد/, /كمية/]);
          const titleCol =
            typeof guessed.titleCol === 'number'
              ? guessed.titleCol
              : guessCol([/period/, /name/, /title/, /product/, /فترة/, /منتج/]);
          const targetCol =
            typeof guessed.targetProfitCol === 'number'
              ? guessed.targetProfitCol
              : guessCol([/target/, /profit/, /ربح/]);

          let fcVal = toNum(detectedKv?.fixedCosts);
          let rVal = toNum(detectedKv?.sellingPricePerUnit);
          let vcVal = toNum(detectedKv?.variableCostPerUnit);
          let volVal =
            toNum(detectedKv?.expectedUnitsToSell) ??
            toNum(detectedKv?.expectedMonthlyUnits);
          let targetVal = toNum(detectedKv?.targetProfit);
          let labelVal =
            typeof sheetObj?.fileName === 'string'
              ? sheetObj.fileName.replace(/\.(xlsx?|csv)$/i, '')
              : 'Imported Sheet';

          const firstRow = rows.find((row) =>
            [fcCol, rCol, vcCol, volCol].some(
              (cIdx) => cIdx !== null && parseNumericLoose(row[cIdx]) !== null,
            ),
          );

          if (firstRow) {
            if (fcVal === null && fcCol !== null) fcVal = parseNumericLoose(firstRow[fcCol]);
            if (rVal === null && rCol !== null) rVal = parseNumericLoose(firstRow[rCol]);
            if (vcVal === null && vcCol !== null) vcVal = parseNumericLoose(firstRow[vcCol]);
            if (volVal === null && volCol !== null) volVal = parseNumericLoose(firstRow[volCol]);
            if (targetVal === null && targetCol !== null) {
              targetVal = parseNumericLoose(firstRow[targetCol]);
            }
            if (titleCol !== null && firstRow[titleCol]) {
              labelVal = firstRow[titleCol];
            }
          } else {
            const inlineText = `${cleanExternal}\n${cleanPrompt}`;
            const matchNum = (re: RegExp): number | null => {
              const m = inlineText.match(re);
              return m && m[1] ? parseNumericLoose(m[1]) : null;
            };
            if (fcVal === null) {
              fcVal = matchNum(
                /(?:fixed\s*costs?|fc|التكلفة\s*الثابتة|التكاليف\s*الثابتة)\s*[:=]?\s*([\d٠-٩.,٫،]+)/i,
              );
            }
            if (rVal === null) {
              rVal = matchNum(
                /(?:unit\s*price|revenue\s*per\s*unit|price|سعر\s*(?:بيع\s*)?(?:الوحدة|البيع)|(?:^|[\s,])r)\s*[:=]?\s*([\d٠-٩.,٫،]+)/i,
              );
            }
            if (vcVal === null) {
              vcVal = matchNum(
                /(?:variable\s*costs?(?:\s*per\s*unit)?|vc|التكلفة\s*المتغيرة(?:\s*للوحدة)?|المتغيرة)\s*[:=]?\s*([\d٠-٩.,٫،]+)/i,
              );
            }
            if (volVal === null) {
              volVal = matchNum(
                /(?:expected\s*(?:monthly\s*)?(?:sales|units)|volume|monthly|units|qty|عدد\s*الوحدات|المبيعات\s*الشهرية|الكمية)\s*[:=]?\s*([\d٠-٩.,٫،]+)/i,
              );
            }
          }

          const previewCalc =
            fcVal !== null && rVal !== null && rVal > 0 && vcVal !== null
              ? runBreakEvenCalculator({
                  fixedCost: fcVal,
                  revenuePerUnit: rVal,
                  variableCostPerUnit: vcVal,
                  volume: volVal,
                  expectedMonthlyUnits: volVal,
                  targetProfit: targetVal,
                })
              : null;

          const proposal = {
            actionType: 'open_new_analysis',
            label: labelVal,
            fixedCosts: fcVal,
            variableCostPerUnit: vcVal,
            sellingPricePerUnit: rVal,
            expectedUnitsToSell: volVal,
            expectedMonthlyUnits: volVal,
            targetProfit: targetVal,
          };

          const colName = (idx: number | null) =>
            idx !== null && headers[idx] ? headers[idx] : null;

          excelImportPreview = {
            fileName:
              typeof sheetObj?.fileName === 'string' ? sheetObj.fileName : undefined,
            sheetName:
              typeof sheetObj?.sheetName === 'string' ? sheetObj.sheetName : undefined,
            rowCount: rows.length,
            mappedColumns: {
              fc:
                colName(fcCol) ??
                (typeof args.fcHeader === 'string' ? args.fcHeader : null) ??
                (fcVal !== null ? 'Detected FC' : null),
              r:
                colName(rCol) ??
                (typeof args.rHeader === 'string' ? args.rHeader : null) ??
                (rVal !== null ? 'Detected R' : null),
              vc:
                colName(vcCol) ??
                (typeof args.vcHeader === 'string' ? args.vcHeader : null) ??
                (vcVal !== null ? 'Detected VC' : null),
              volume:
                colName(volCol) ??
                (typeof args.volumeHeader === 'string' ? args.volumeHeader : null) ??
                (volVal !== null ? 'Detected Volume' : null),
              period: colName(titleCol),
              targetProfit: colName(targetCol),
            },
            proposal,
          };

          toolOutput = {
            mappedColumns: excelImportPreview.mappedColumns,
            rowCount: rows.length,
            extractedSampleValues: {
              fixedCost: fcVal,
              revenuePerUnit: rVal,
              variableCostPerUnit: vcVal,
              volume: volVal,
              targetProfit: targetVal,
              label: labelVal,
            },
            calculatedPreview: previewCalc,
            confirmationRequired: true,
          };
        } else if (fnName === 'propose_extracted_numbers') {
          const fcExt = toNum(args.fixedCosts);
          const rExt = toNum(args.sellingPricePerUnit);
          const vcExt = toNum(args.variableCostPerUnit);
          const qExt = toNum(args.expectedUnitsToSell);
          const monthlyExt = toNum(args.expectedMonthlyUnits) ?? qExt;
          const targetExt = toNum(args.targetProfit);
          const hasAnyNumber = [fcExt, rExt, vcExt, qExt, monthlyExt, targetExt].some(
            (v) => v !== null,
          );

          if (!hasAnyNumber) {
            toolOutput = {
              found: false,
              confirmationRequired: false,
              message: 'No break-even financial numbers were found in the attached files.',
            };
          } else {
            const labelExt =
              typeof args.label === 'string' && args.label.trim()
                ? args.label.trim().slice(0, 100)
                : validatedAttachments[0]?.name.replace(/\.[^.]+$/, '') ||
                  'Attached File';
            proposedChange = {
              actionType: 'open_new_analysis',
              isExtractionProposal: true,
              label: labelExt,
              fixedCosts: fcExt,
              variableCostPerUnit: vcExt,
              sellingPricePerUnit: rExt,
              expectedUnitsToSell: qExt,
              expectedMonthlyUnits: monthlyExt,
              targetProfit: targetExt,
            };
            const previewCalc =
              fcExt !== null && rExt !== null && rExt > 0 && vcExt !== null
                ? runBreakEvenCalculator({
                    fixedCost: fcExt,
                    revenuePerUnit: rExt,
                    variableCostPerUnit: vcExt,
                    volume: qExt,
                    expectedMonthlyUnits: monthlyExt,
                    targetProfit: targetExt,
                  })
                : null;
            toolOutput = {
              found: true,
              confirmationRequired: true,
              extracted: {
                label: labelExt,
                fixedCosts: fcExt,
                sellingPricePerUnit: rExt,
                variableCostPerUnit: vcExt,
                expectedUnitsToSell: qExt,
                expectedMonthlyUnits: monthlyExt,
                targetProfit: targetExt,
              },
              calculatedPreview: previewCalc,
            };
          }
        }

        return {
          functionResponse: {
            id: call.id,
            name: fnName,
            response: toolOutput,
          },
        };
      };

      for (let i = 0; i < attempts.length; i++) {
        const { model: candidate, thinkingLevel } = attempts[i];
        if (clientClosed) return;

        // Reset per-attempt state
        missingFields = [];
        proposedChange = null;
        whatIfRows = null;
        offerPdfExport = false;
        excelImportPreview = null;
        groundingLinks = [];
        let emittedAnyDelta = false;

        try {
          usedModel = candidate;
          const timeoutMs = validatedAttachments.length > 0 ? 45_000 : 20_000;
          const attemptDeadline = Date.now() + timeoutMs;
          const initialParts: Part[] = [
            ...validatedAttachments.map((att) => ({
              inlineData: {
                mimeType: att.mimeType,
                data: att.dataBase64,
              },
            })),
            { text: fullUserMessage },
          ];
          const contents: Content[] = [
            { role: 'user', parts: initialParts },
          ];

          for (let round = 0; round < 3; round++) {
            if (clientClosed) return;
            const remainingMs = Math.max(3_000, attemptDeadline - Date.now());
            const roundSignal = AbortSignal.any([
              reqAbortController.signal,
              AbortSignal.timeout(remainingMs),
            ]);

            const useHybridTools =
              round === 0 && (needsWebSearch || directToolDecls.length > 0);
            const activeTools = useHybridTools
              ? [
                  ...(needsWebSearch ? [{ googleSearch: {} }] : []),
                  ...(directToolDecls.length > 0
                    ? [{ functionDeclarations: directToolDecls }]
                    : []),
                ]
              : needsWebSearch
                ? [{ googleSearch: {} }]
                : undefined;

            const useHybridFlag =
              needsWebSearch && directToolDecls.length > 0 && round === 0;

            const streamResult = await ai.models.generateContentStream({
              model: candidate,
              contents,
              config: {
                systemInstruction,
                thinkingConfig: { thinkingLevel },
                ...(activeTools && activeTools.length > 0 ? { tools: activeTools } : {}),
                ...(useHybridFlag
                  ? { toolConfig: { includeServerSideToolInvocations: true } }
                  : {}),
                abortSignal: roundSignal,
              },
            });

            const collectedParts: Part[] = [];
            const fnCalls: { id?: string; name?: string; args?: unknown }[] = [];
            let roundText = '';

            for await (const chunk of streamResult) {
              if (clientClosed) return;

              const chunkParts = chunk.candidates?.[0]?.content?.parts;
              if (Array.isArray(chunkParts)) {
                for (const part of chunkParts) {
                  collectedParts.push(part);
                }
              }

              if (Array.isArray(chunk.functionCalls) && chunk.functionCalls.length > 0) {
                for (const fc of chunk.functionCalls) {
                  fnCalls.push(fc);
                }
              }

              const chunksMeta =
                chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
              if (Array.isArray(chunksMeta)) {
                for (const g of chunksMeta) {
                  const web = (g as { web?: { uri?: string; title?: string } }).web;
                  if (web?.uri && !groundingLinks.some((x) => x.uri === web.uri)) {
                    groundingLinks.push({
                      title: web.title || web.uri,
                      uri: web.uri,
                    });
                  }
                }
              }

              const delta = chunk.text || '';
              if (delta && fnCalls.length === 0) {
                roundText += delta;
                emittedAnyDelta = true;
                sendSse('delta', { text: delta });
              }
            }

            if (fnCalls.length === 0) {
              finalReplyText = roundText.trim() || undefined;
              break;
            }

            // Preserve complete model content (including thoughtSignatures / server tool calls)
            contents.push({ role: 'model', parts: collectedParts });

            // Execute all independent function calls in parallel
            const responseParts = await Promise.all(
              fnCalls.map((call) => executeSingleToolCall(call)),
            );
            contents.push({ role: 'user', parts: responseParts });
          }

          if (finalReplyText) break;
        } catch (modelErr) {
          if (clientClosed) return;
          lastError = modelErr;
          if (emittedAnyDelta && i < attempts.length - 1) {
            sendSse('reset', {});
          }
          if (i < attempts.length - 1) {
            await new Promise((r) => setTimeout(r, 250));
          }
        }
      }

      if (clientClosed) return;

      if (!finalReplyText) {
        if (lastError) throw lastError;
        if (wantsStream) {
          sendSse('error', {
            errorCode: 'EMPTY_RESPONSE',
            message:
              detectedLang === 'ar'
                ? 'لم يتمكن المساعد من توليد رد. يرجى المحاولة مرة أخرى.'
                : detectedLang === 'de'
                  ? 'Der Assistent konnte keine Antwort erzeugen. Bitte erneut versuchen.'
                  : 'The assistant returned an empty response. Please try again.',
          });
          res.end();
        } else {
          res.status(502).json({
            errorCode: 'EMPTY_RESPONSE',
            message: 'The AI model returned an empty response. Please try again.',
          });
        }
        return;
      }

      let replyWithHeader = finalReplyText;
      if (
        validMode === 'my_data' &&
        validatedAttachments.length === 0 &&
        !isCompareIntent &&
        liveDataUsedLine &&
        !/^(?:Data used:|البيانات المستخدمة:|Verwendete Daten:)/i.test(
          replyWithHeader.trim(),
        )
      ) {
        replyWithHeader = `${liveDataUsedLine}\n\n${replyWithHeader}`;
      }

      const payload = {
        reply: replyWithHeader,
        usedSkill,
        missingFields,
        proposedChange,
        whatIfRows,
        offerPdfExport,
        excelImportPreview,
        groundingLinks: groundingLinks.slice(0, 5),
        canExplainMore: !isExplainMore && !isReportIntent,
        detectedLanguage: detectedLang,
        model: usedModel,
      };

      if (wantsStream) {
        sendSse('done', payload);
        res.end();
      } else {
        res.json(payload);
      }
    } catch (err) {
      if (clientClosed) return;
      let msg = err instanceof Error ? err.message : 'AI request failed.';
      const errName = err instanceof Error ? err.name : '';
      try {
        const parsed = JSON.parse(msg) as { error?: { message?: string } };
        if (parsed?.error?.message) msg = parsed.error.message;
      } catch {
        // plain string message
      }
      if (
        errName === 'AbortError' ||
        errName === 'TimeoutError' ||
        msg.toLowerCase().includes('this operation was aborted') ||
        msg.toLowerCase().includes('timed out')
      ) {
        msg =
          detectedLang === 'ar'
            ? 'استغرق المساعد وقتاً أطول من المتوقع. يرجى المحاولة مرة أخرى.'
            : detectedLang === 'de'
              ? 'Die Antwort hat länger als erwartet gedauert. Bitte erneut versuchen.'
              : 'The assistant took longer than expected to respond. Please try again.';
      }
      if (wantsStream) {
        sendSse('error', { errorCode: 'AI_UPSTREAM_ERROR', message: msg });
        res.end();
      } else {
        res.status(502).json({
          errorCode: 'AI_UPSTREAM_ERROR',
          message: msg,
        });
      }
    }
  });

  // ===========================================================================
  // Structured Image / PDF Import Extraction (Server-side Gemini Vision/PDF)
  // ===========================================================================
  app.post(
    '/api/ai/extract-import',
    express.json({ limit: '15mb' }),
    async (req, res) => {
      const client = getGeminiClient();
      if (!client) {
        res.status(503).json({
          errorCode: 'AI_NOT_CONFIGURED',
          missingEnvVars: ['GEMINI_API_KEY'],
          message: 'AI extraction is unavailable because GEMINI_API_KEY is missing.',
        });
        return;
      }

      const { file, language, targetMode } = (req.body || {}) as {
        file?: { name?: string; mimeType?: string; dataBase64?: string };
        language?: string;
        targetMode?: string;
      };

      const uiLang: 'en' | 'ar' | 'de' =
        language === 'ar' || language === 'de' ? language : 'en';
      const preferredMode: 'single' | 'basket' =
        targetMode === 'basket' ? 'basket' : 'single';

      if (!file || typeof file !== 'object') {
        res.status(400).json({
          errorCode: 'MISSING_FILE',
          message: 'An image or PDF file is required.',
        });
        return;
      }

      const normMime =
        typeof file.mimeType === 'string'
          ? file.mimeType.trim().toLowerCase()
          : '';
      const allowedMimes = new Set([
        'image/jpeg',
        'image/png',
        'image/webp',
        'application/pdf',
      ]);
      if (!allowedMimes.has(normMime)) {
        res.status(400).json({
          errorCode: 'INVALID_FILE_TYPE',
          message: 'Only JPG, PNG, WebP images and PDF documents are supported.',
        });
        return;
      }

      const rawB64 = typeof file.dataBase64 === 'string' ? file.dataBase64.trim() : '';
      const cleanB64 = rawB64.replace(/^data:[^;]+;base64,/, '');
      if (!cleanB64 || !/^[A-Za-z0-9+/=]+$/.test(cleanB64)) {
        res.status(400).json({
          errorCode: 'INVALID_FILE_DATA',
          message: 'Invalid base64 file content.',
        });
        return;
      }

      const buf = Buffer.from(cleanB64, 'base64');
      if (buf.length === 0 || buf.length > 10 * 1024 * 1024) {
        res.status(400).json({
          errorCode: 'FILE_TOO_LARGE',
          message: 'File exceeds the 10 MB maximum size limit.',
        });
        return;
      }

      const matchesMagic =
        (normMime === 'image/jpeg' &&
          buf.length >= 3 &&
          buf[0] === 0xff &&
          buf[1] === 0xd8 &&
          buf[2] === 0xff) ||
        (normMime === 'image/png' &&
          buf.length >= 4 &&
          buf[0] === 0x89 &&
          buf[1] === 0x50 &&
          buf[2] === 0x4e &&
          buf[3] === 0x47) ||
        (normMime === 'image/webp' &&
          buf.length >= 12 &&
          buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
          buf.subarray(8, 12).toString('ascii') === 'WEBP') ||
        (normMime === 'application/pdf' &&
          buf.length >= 5 &&
          buf.subarray(0, 5).toString('ascii') === '%PDF-');

      if (!matchesMagic) {
        res.status(400).json({
          errorCode: 'INVALID_FILE_CONTENT',
          message: 'File content does not match its declared type.',
        });
        return;
      }

      const safeFileName =
        typeof file.name === 'string' && file.name.trim()
          ? file.name.trim().slice(0, 120)
          : normMime === 'application/pdf'
            ? 'document.pdf'
            : 'image';

      const extractionSchema = {
        type: Type.OBJECT,
        properties: {
          foundAny: {
            type: Type.BOOLEAN,
            description:
              'True only if at least one explicit break-even input number or product row was read directly from the document.',
          },
          detectedKind: {
            type: Type.STRING,
            enum: ['single', 'basket'],
            description:
              'Use "basket" when the file lists multiple products with prices/costs/mix percentages; otherwise "single".',
          },
          title: {
            type: Type.STRING,
            description: 'Short title or product/period name explicitly visible in the file.',
          },
          currency: {
            type: Type.STRING,
            description: 'Currency code (EGP, USD, SAR, AED, EUR, GBP) only if explicitly shown.',
          },
          fixedCosts: {
            type: Type.NUMBER,
            description: 'Total Fixed Costs (FC) literally read from the file.',
          },
          sellingPricePerUnit: {
            type: Type.NUMBER,
            description: 'Single-product selling price per unit (R) literally read from the file.',
          },
          variableCostPerUnit: {
            type: Type.NUMBER,
            description: 'Single-product variable cost per unit (VC) literally read from the file.',
          },
          expectedUnitsToSell: {
            type: Type.NUMBER,
            description: 'Units sold / expected units (Q) literally read from the file.',
          },
          expectedMonthlyUnits: {
            type: Type.NUMBER,
            description: 'Expected monthly units literally read from the file.',
          },
          targetProfit: {
            type: Type.NUMBER,
            description: 'Target profit literally read from the file.',
          },
          products: {
            type: Type.ARRAY,
            description:
              'Product rows when the document contains a multi-product table or product basket.',
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                sellingPrice: { type: Type.NUMBER },
                variableCost: { type: Type.NUMBER },
                mixPct: { type: Type.NUMBER },
              },
            },
          },
          summaryNote: {
            type: Type.STRING,
            description: 'Brief 1-sentence factual note describing what was read.',
          },
        },
        required: ['foundAny', 'detectedKind'],
      };

      const targetLangName =
        uiLang === 'ar' ? 'Arabic' : uiLang === 'de' ? 'German' : 'English';

      const systemPrompt = [
        'You are a strict OCR and financial number extractor for the BreakPoint Break-Even Point app.',
        `User active form preference: ${preferredMode === 'basket' ? 'Multi-Product Basket' : 'Single-Product Break-Even'}.`,
        `Write summaryNote in ${targetLangName}.`,
        'STRICT RULES:',
        '1. Extract ONLY numbers and labels literally visible in the attached image or PDF.',
        '2. NEVER invent, guess, extrapolate, or fill in missing numbers. Omit any field that is not clearly visible.',
        '3. If the document shows multiple products (with unit prices, variable costs, and/or sales mix %), set detectedKind="basket" and populate products[] (do NOT invent mixPct if absent).',
        '4. If the document shows single-product break-even figures (Fixed Costs FC, Selling Price R, Variable Cost VC, Units Q, Target Profit), set detectedKind="single".',
        '5. If no break-even financial numbers can be read cleanly, set foundAny=false.',
      ].join('\n');

      try {
        const resp = await client.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  inlineData: {
                    mimeType: normMime,
                    data: cleanB64,
                  },
                },
                {
                  text: `Extract BreakPoint break-even inputs from "${safeFileName}". Preferred mode: ${preferredMode}. Return strict JSON matching the schema without inventing missing values.`,
                },
              ],
            },
          ],
          config: {
            systemInstruction: systemPrompt,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: extractionSchema,
          },
        });

        const rawText = resp.text || '';
        const parsed = JSON.parse(rawText) as Record<string, unknown>;

        const cleanPosNum = (v: unknown): number | null =>
          typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;

        const allowedCurrencies = new Set([
          'EGP',
          'USD',
          'SAR',
          'AED',
          'EUR',
          'GBP',
        ]);
        const currencyRaw =
          typeof parsed.currency === 'string'
            ? parsed.currency.trim().toUpperCase()
            : '';
        const currency = allowedCurrencies.has(currencyRaw)
          ? currencyRaw
          : null;

        const productsRaw = Array.isArray(parsed.products)
          ? parsed.products
          : [];
        const products = productsRaw
          .map((row) => {
            if (!row || typeof row !== 'object') return null;
            const r = row as Record<string, unknown>;
            const name =
              typeof r.name === 'string' ? r.name.trim().slice(0, 120) : '';
            const sellingPrice = cleanPosNum(r.sellingPrice);
            const variableCost = cleanPosNum(r.variableCost);
            const mixPct = cleanPosNum(r.mixPct);
            if (
              !name &&
              sellingPrice === null &&
              variableCost === null &&
              mixPct === null
            ) {
              return null;
            }
            return {
              name,
              sellingPrice,
              variableCost,
              mixPct,
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);

        const fixedCosts = cleanPosNum(parsed.fixedCosts);
        const sellingPricePerUnit = cleanPosNum(parsed.sellingPricePerUnit);
        const variableCostPerUnit = cleanPosNum(parsed.variableCostPerUnit);
        const expectedUnitsToSell = cleanPosNum(parsed.expectedUnitsToSell);
        const expectedMonthlyUnits = cleanPosNum(parsed.expectedMonthlyUnits);
        const targetProfit = cleanPosNum(parsed.targetProfit);

        const hasSingleValues = [
          fixedCosts,
          sellingPricePerUnit,
          variableCostPerUnit,
          expectedUnitsToSell,
          expectedMonthlyUnits,
          targetProfit,
        ].some((v) => v !== null);

        const foundAny =
          Boolean(parsed.foundAny) && (hasSingleValues || products.length > 0);

        const detectedKind: 'single' | 'basket' =
          parsed.detectedKind === 'basket' && products.length > 0
            ? 'basket'
            : products.length >= 2 && preferredMode === 'basket'
              ? 'basket'
              : 'single';

        res.json({
          foundAny,
          detectedKind,
          title:
            typeof parsed.title === 'string' && parsed.title.trim()
              ? parsed.title.trim().slice(0, 120)
              : safeFileName.replace(/\.[^.]+$/, ''),
          currency,
          fixedCosts,
          sellingPricePerUnit,
          variableCostPerUnit,
          expectedUnitsToSell,
          expectedMonthlyUnits,
          targetProfit,
          products,
          summaryNote:
            typeof parsed.summaryNote === 'string'
              ? parsed.summaryNote.trim().slice(0, 280)
              : '',
        });
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not extract numbers from the uploaded file.';
        res.status(502).json({
          errorCode: 'EXTRACTION_FAILED',
          message: msg,
        });
      }
    },
  );

  // ===========================================================================
  // Email 6-Digit OTP Authentication & Secure Cookie Session Endpoints
  // ===========================================================================
  app.get('/api/auth/status', (_req, res) => {
    const emailConfig = getEmailProviderConfig();
    res.json({
      emailDeliveryConfigured: emailConfig.configured,
      missingEnvVars: emailConfig.missingEnvVars,
    });
  });

  app.get('/api/auth/session', requireAuth, (req: AuthedRequest, res) => {
    const email = req.userEmail!;
    const profile = readServerUserProfile(email);
    res.json({
      authenticated: true,
      email,
      firstName: profile?.firstName || '',
      loginCount: profile?.loginCount ?? 1,
      preferredLanguage: profile?.preferredLanguage,
      preferredCurrency: profile?.preferredCurrency,
      preferredTheme: profile?.preferredTheme,
      needsName: !profile || !profile.firstName.trim(),
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.post('/api/auth/request-otp', async (req, res) => {
    const emailRaw = String((req.body as { email?: string })?.email || '')
      .trim()
      .toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailRaw) || emailRaw.length > 254) {
      res.status(400).json({ errorCode: 'INVALID_EMAIL', message: 'Valid email is required.' });
      return;
    }

    const emailConfig = getEmailProviderConfig();
    if (!emailConfig.configured) {
      res.status(503).json({
        errorCode: 'EMAIL_NOT_CONFIGURED',
        missingEnvVars: emailConfig.missingEnvVars,
        message:
          'Email OTP delivery is not configured on this server (RESEND_API_KEY missing).',
      });
      return;
    }

    // Enforce 30-second cooldown between resends for the same email
    const existing = otpStore.get(emailRaw);
    if (existing && Date.now() - existing.lastSentAt < 30_000) {
      const retryAfterSeconds = Math.ceil(
        (30_000 - (Date.now() - existing.lastSentAt)) / 1000,
      );
      res.status(429).json({
        errorCode: 'OTP_COOLDOWN',
        retryAfterSeconds,
        message: `Please wait ${retryAfterSeconds}s before requesting another code.`,
      });
      return;
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(code, salt, 32).toString('hex');
    const nowMs = Date.now();
    otpStore.set(emailRaw, {
      hash,
      salt,
      expiresAt: nowMs + 10 * 60 * 1000,
      lastSentAt: nowMs,
      attempts: 0,
    });

    try {
      const fromEmail =
        process.env.RESEND_FROM_EMAIL?.trim() || 'BreakPoint <onboarding@resend.dev>';
      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [emailRaw],
          subject: 'Your BreakPoint sign-in code',
          text: `Your BreakPoint verification code is ${code}. It expires in 10 minutes and can be used once.`,
        }),
      });

      if (!resendRes.ok) {
        const errBody = await resendRes.text();
        otpStore.delete(emailRaw);
        res.status(502).json({
          errorCode: 'EMAIL_SEND_FAILED',
          message: `Email provider error: ${errBody.slice(0, 200)}`,
        });
        return;
      }

      res.json({ sent: true, expiresInSeconds: 600, cooldownSeconds: 30 });
    } catch (err) {
      otpStore.delete(emailRaw);
      res.status(502).json({
        errorCode: 'EMAIL_SEND_FAILED',
        message: err instanceof Error ? err.message : 'Failed to send OTP email.',
      });
    }
  });

  app.post('/api/auth/verify-otp', (req, res) => {
    const emailRaw = String((req.body as { email?: string })?.email || '')
      .trim()
      .toLowerCase();
    const codeRaw = String((req.body as { code?: string })?.code || '').trim();
    const record = otpStore.get(emailRaw);

    if (!record || record.expiresAt < Date.now()) {
      otpStore.delete(emailRaw);
      res.status(400).json({
        errorCode: 'OTP_EXPIRED',
        message: 'Verification code expired or not found. Please request a new code.',
      });
      return;
    }

    if (record.attempts >= 5) {
      otpStore.delete(emailRaw);
      res.status(429).json({
        errorCode: 'TOO_MANY_ATTEMPTS',
        message: 'Maximum 5 attempts reached. Please request a new code.',
      });
      return;
    }

    if (!/^\d{6}$/.test(codeRaw)) {
      record.attempts += 1;
      const attemptsRemaining = Math.max(0, 5 - record.attempts);
      if (record.attempts >= 5) {
        otpStore.delete(emailRaw);
        res.status(429).json({
          errorCode: 'TOO_MANY_ATTEMPTS',
          attemptsRemaining: 0,
          message: 'Maximum 5 attempts reached. Please request a new code.',
        });
        return;
      }
      res.status(400).json({
        errorCode: 'OTP_INVALID',
        attemptsRemaining,
        message: `Incorrect verification code. ${attemptsRemaining} attempt(s) left.`,
      });
      return;
    }

    const derived = crypto.scryptSync(codeRaw, record.salt, 32);
    const stored = Buffer.from(record.hash, 'hex');
    if (derived.length !== stored.length || !crypto.timingSafeEqual(derived, stored)) {
      record.attempts += 1;
      const attemptsRemaining = Math.max(0, 5 - record.attempts);
      if (record.attempts >= 5) {
        otpStore.delete(emailRaw);
        res.status(429).json({
          errorCode: 'TOO_MANY_ATTEMPTS',
          attemptsRemaining: 0,
          message: 'Maximum 5 attempts reached. Please request a new code.',
        });
        return;
      }
      res.status(400).json({
        errorCode: 'OTP_INVALID',
        attemptsRemaining,
        message: `Incorrect verification code. ${attemptsRemaining} attempt(s) left.`,
      });
      return;
    }

    // One-use only: delete immediately after verification
    otpStore.delete(emailRaw);

    const now = new Date().toISOString();
    const existingProfile = readServerUserProfile(emailRaw);
    const nextProfile: ServerUserProfile = existingProfile
      ? {
          ...existingProfile,
          loginCount: existingProfile.firstName.trim()
            ? existingProfile.loginCount + 1
            : 1,
          updatedAt: now,
        }
      : {
          email: emailRaw,
          firstName: '',
          loginCount: 1,
          createdAt: now,
          updatedAt: now,
        };
    writeServerUserProfile(nextProfile);

    const token = signSessionToken(emailRaw);
    setSessionCookie(req, res, token);

    res.json({
      authenticated: true,
      email: emailRaw,
      firstName: nextProfile.firstName,
      loginCount: nextProfile.loginCount,
      preferredLanguage: nextProfile.preferredLanguage,
      preferredCurrency: nextProfile.preferredCurrency,
      preferredTheme: nextProfile.preferredTheme,
      needsName: !nextProfile.firstName.trim(),
      token,
    });
  });

  app.post('/api/auth/profile', requireAuth, (req: AuthedRequest, res) => {
    const email = req.userEmail!;
    const rawName = String((req.body as { firstName?: string })?.firstName || '')
      .trim()
      .slice(0, 64);
    if (!rawName) {
      res.status(400).json({ errorCode: 'INVALID_NAME', message: 'First name is required.' });
      return;
    }
    const now = new Date().toISOString();
    const existing = readServerUserProfile(email);
    const updated: ServerUserProfile = {
      ...(existing || {}),
      email,
      firstName: rawName,
      loginCount: existing?.loginCount ?? 1,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    writeServerUserProfile(updated);
    res.json({
      email,
      firstName: updated.firstName,
      loginCount: updated.loginCount,
      preferredLanguage: updated.preferredLanguage,
      preferredCurrency: updated.preferredCurrency,
      preferredTheme: updated.preferredTheme,
      needsName: false,
    });
  });

  app.post('/api/auth/preferences', requireAuth, (req: AuthedRequest, res) => {
    const email = req.userEmail!;
    const body = (req.body || {}) as {
      preferredLanguage?: unknown;
      preferredCurrency?: unknown;
      preferredTheme?: unknown;
    };
    const existing = readServerUserProfile(email);
    const now = new Date().toISOString();
    const nextLang =
      body.preferredLanguage === 'en' ||
      body.preferredLanguage === 'ar' ||
      body.preferredLanguage === 'de'
        ? body.preferredLanguage
        : existing?.preferredLanguage;
    const nextCurrency =
      body.preferredCurrency === 'EGP' ||
      body.preferredCurrency === 'USD' ||
      body.preferredCurrency === 'EUR'
        ? body.preferredCurrency
        : existing?.preferredCurrency;
    const nextTheme =
      body.preferredTheme === 'light' || body.preferredTheme === 'dark'
        ? body.preferredTheme
        : existing?.preferredTheme;

    const updated: ServerUserProfile = {
      email,
      firstName: existing?.firstName || '',
      loginCount: existing?.loginCount ?? 1,
      preferredLanguage: nextLang,
      preferredCurrency: nextCurrency,
      preferredTheme: nextTheme,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    writeServerUserProfile(updated);
    res.json({
      ok: true,
      preferredLanguage: updated.preferredLanguage,
      preferredCurrency: updated.preferredCurrency,
      preferredTheme: updated.preferredTheme,
    });
  });

  // ===========================================================================
  // Per-User Protected Storage Endpoints (Email OTP Sessions)
  // ===========================================================================
  app.get('/api/analyses', requireAuth, (req: AuthedRequest, res) => {
    try {
      const filePath = getUserStoragePath(req.userEmail!);
      if (!fs.existsSync(filePath)) {
        res.json({ analyses: [], updatedAt: null });
        return;
      }
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
        analyses?: unknown[];
        updatedAt?: string;
      };
      res.json({
        analyses: Array.isArray(raw.analyses) ? raw.analyses : [],
        updatedAt: raw.updatedAt ?? null,
      });
    } catch {
      res.status(500).json({
        errorCode: 'STORAGE_READ_ERROR',
        message: 'Could not read saved analyses.',
      });
    }
  });

  app.put('/api/analyses', requireAuth, (req: AuthedRequest, res) => {
    const { analyses } = (req.body || {}) as { analyses?: unknown };
    if (!Array.isArray(analyses)) {
      res.status(400).json({ errorCode: 'INVALID_PAYLOAD', message: 'Expected analyses array.' });
      return;
    }
    try {
      const filePath = getUserStoragePath(req.userEmail!);
      const updatedAt = new Date().toISOString();
      fs.writeFileSync(
        filePath,
        JSON.stringify({ analyses, updatedAt }, null, 2),
        'utf8',
      );
      res.json({ synced: true, count: analyses.length, updatedAt });
    } catch {
      res.status(500).json({
        errorCode: 'STORAGE_WRITE_ERROR',
        message: 'Could not save analyses.',
      });
    }
  });

  app.get('/api/ai/chats', requireAuth, (req: AuthedRequest, res) => {
    try {
      const filePath = getUserAiChatsPath(req.userEmail!);
      if (!fs.existsSync(filePath)) {
        res.json({ chats: [], updatedAt: null });
        return;
      }
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
        chats?: unknown[];
        updatedAt?: string;
      };
      res.json({
        chats: Array.isArray(raw.chats) ? raw.chats : [],
        updatedAt: raw.updatedAt ?? null,
      });
    } catch {
      res.status(500).json({
        errorCode: 'STORAGE_READ_ERROR',
        message: 'Could not read saved AI chats.',
      });
    }
  });

  app.put('/api/ai/chats', requireAuth, (req: AuthedRequest, res) => {
    const { chats } = (req.body || {}) as { chats?: unknown };
    if (!Array.isArray(chats)) {
      res.status(400).json({ errorCode: 'INVALID_PAYLOAD', message: 'Expected chats array.' });
      return;
    }
    try {
      const filePath = getUserAiChatsPath(req.userEmail!);
      const updatedAt = new Date().toISOString();
      fs.writeFileSync(
        filePath,
        JSON.stringify({ chats: chats.slice(0, 30), updatedAt }, null, 2),
        'utf8',
      );
      res.json({ synced: true, count: chats.length, updatedAt });
    } catch {
      res.status(500).json({
        errorCode: 'STORAGE_WRITE_ERROR',
        message: 'Could not save AI chats.',
      });
    }
  });

  app.get('/api/ai/memory', requireAuth, (req: AuthedRequest, res) => {
    try {
      const filePath = getUserAiMemoryPath(req.userEmail!);
      if (!fs.existsSync(filePath)) {
        res.json({ memory: null });
        return;
      }
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
        memory?: unknown;
      };
      res.json({ memory: raw.memory ?? null });
    } catch {
      res.status(500).json({ errorCode: 'STORAGE_READ_ERROR', message: 'Could not read AI memory.' });
    }
  });

  app.put('/api/ai/memory', requireAuth, (req: AuthedRequest, res) => {
    const { memory } = (req.body || {}) as { memory?: unknown };
    try {
      const filePath = getUserAiMemoryPath(req.userEmail!);
      if (!memory) {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        res.json({ ok: true, cleared: true });
        return;
      }
      const updatedAt = new Date().toISOString();
      fs.writeFileSync(
        filePath,
        JSON.stringify({ memory, updatedAt }, null, 2),
        'utf8',
      );
      res.json({ ok: true, updatedAt });
    } catch {
      res.status(500).json({ errorCode: 'STORAGE_WRITE_ERROR', message: 'Could not save AI memory.' });
    }
  });

  app.get('/api/scenario-sets', requireAuth, (req: AuthedRequest, res) => {
    try {
      const filePath = getUserScenarioSetsPath(req.userEmail!);
      if (!fs.existsSync(filePath)) {
        res.json({ scenarioSets: [], updatedAt: null });
        return;
      }
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
        scenarioSets?: unknown[];
        updatedAt?: string;
      };
      res.json({
        scenarioSets: Array.isArray(raw.scenarioSets) ? raw.scenarioSets : [],
        updatedAt: raw.updatedAt ?? null,
      });
    } catch {
      res.status(500).json({
        errorCode: 'STORAGE_READ_ERROR',
        message: 'Could not read saved scenario sets.',
      });
    }
  });

  app.put('/api/scenario-sets', requireAuth, (req: AuthedRequest, res) => {
    const { scenarioSets } = (req.body || {}) as { scenarioSets?: unknown };
    if (!Array.isArray(scenarioSets)) {
      res.status(400).json({
        errorCode: 'INVALID_PAYLOAD',
        message: 'Expected scenarioSets array.',
      });
      return;
    }
    try {
      const filePath = getUserScenarioSetsPath(req.userEmail!);
      const updatedAt = new Date().toISOString();
      fs.writeFileSync(
        filePath,
        JSON.stringify({ scenarioSets, updatedAt }, null, 2),
        'utf8',
      );
      res.json({ synced: true, count: scenarioSets.length, updatedAt });
    } catch {
      res.status(500).json({
        errorCode: 'STORAGE_WRITE_ERROR',
        message: 'Could not save scenario sets.',
      });
    }
  });

  app.get('/api/multi-product-analyses', requireAuth, (req: AuthedRequest, res) => {
    try {
      const filePath = getUserMultiProductAnalysesPath(req.userEmail!);
      if (!fs.existsSync(filePath)) {
        res.json({ multiProductAnalyses: [], updatedAt: null });
        return;
      }
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
        multiProductAnalyses?: unknown[];
        updatedAt?: string;
      };
      res.json({
        multiProductAnalyses: Array.isArray(raw.multiProductAnalyses)
          ? raw.multiProductAnalyses
          : [],
        updatedAt: raw.updatedAt ?? null,
      });
    } catch {
      res.status(500).json({
        errorCode: 'STORAGE_READ_ERROR',
        message: 'Could not read saved multi-product analyses.',
      });
    }
  });

  app.put('/api/multi-product-analyses', requireAuth, (req: AuthedRequest, res) => {
    const { multiProductAnalyses } = (req.body || {}) as {
      multiProductAnalyses?: unknown;
    };
    if (!Array.isArray(multiProductAnalyses)) {
      res.status(400).json({
        errorCode: 'INVALID_PAYLOAD',
        message: 'Expected multiProductAnalyses array.',
      });
      return;
    }
    try {
      const filePath = getUserMultiProductAnalysesPath(req.userEmail!);
      const updatedAt = new Date().toISOString();
      fs.writeFileSync(
        filePath,
        JSON.stringify(
          { multiProductAnalyses, updatedAt },
          null,
          2,
        ),
        'utf8',
      );
      res.json({
        synced: true,
        count: multiProductAnalyses.length,
        updatedAt,
      });
    } catch {
      res.status(500).json({
        errorCode: 'STORAGE_WRITE_ERROR',
        message: 'Could not save multi-product analyses.',
      });
    }
  });

  // Clean JSON responses for body parser / API errors (413 payload too large, 400 malformed JSON)
  app.use('/api', (err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const errObj = (err && typeof err === 'object' ? err : {}) as {
      type?: string;
      status?: number;
      statusCode?: number;
      message?: string;
    };
    if (errObj.type === 'entity.too.large' || errObj.status === 413 || errObj.statusCode === 413) {
      res.status(413).json({
        errorCode: 'PAYLOAD_TOO_LARGE',
        message: 'Uploaded payload exceeds the maximum allowed size.',
      });
      return;
    }
    if (errObj.type === 'entity.parse.failed' || errObj.status === 400 || errObj.statusCode === 400) {
      res.status(400).json({
        errorCode: 'INVALID_JSON',
        message: 'Malformed JSON request body.',
      });
      return;
    }
    res.status(errObj.status || errObj.statusCode || 500).json({
      errorCode: 'API_ERROR',
      message: errObj.message || 'Internal server error.',
    });
  });

  // ===========================================================================
  // Vite Middleware (Dev) or Static Assets (Production)
  // ===========================================================================
  let viteServer: Awaited<ReturnType<typeof createViteServer>> | null = null;
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr:
          process.env.DISABLE_HMR === 'true'
            ? false
            : { server: httpServer },
        ws: process.env.DISABLE_HMR === 'true' ? (false as const) : undefined,
      },
      appType: 'spa',
    });
    viteServer = vite;
    if (process.env.DISABLE_HMR === 'true') {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const result = await vite.transformRequest('/@vite/client');
          if (!result?.code) return next();
          const patched = result.code.replace(
            'transport.connect(createHMRHandler(handleMessage));',
            'transport.send = async () => {}; /* HMR disabled: WebSocket skipped */',
          );
          res.type('application/javascript').send(patched);
        } catch (err) {
          next(err);
        }
      });
    }
    app.use((req, res, next) => {
      if (req.path === '/sw.js') {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Service-Worker-Allowed', '/');
      } else if (
        req.path === '/manifest.json' ||
        req.path === '/manifest.webmanifest'
      ) {
        res.setHeader(
          'Content-Type',
          'application/manifest+json; charset=utf-8',
        );
        res.setHeader('Cache-Control', 'no-cache');
      }
      next();
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (base === 'sw.js') {
            res.setHeader(
              'Cache-Control',
              'no-cache, no-store, must-revalidate',
            );
            res.setHeader('Service-Worker-Allowed', '/');
          } else if (
            base === 'manifest.json' ||
            base === 'manifest.webmanifest'
          ) {
            res.setHeader(
              'Content-Type',
              'application/manifest+json; charset=utf-8',
            );
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      if (viteServer) {
        await viteServer.close();
      }
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
        setTimeout(resolve, 1500);
      });
    } catch (err) {
      console.error(`Error during ${signal} shutdown:`, err);
    } finally {
      process.exit(0);
    }
  };
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });

  httpServer.on('error', (err) => {
    console.error('BreakPoint HTTP server error:', err);
  });

  httpServer.listen(PORT, HOST, () => {
    console.log(`BreakPoint server listening on http://${HOST}:${PORT}`);
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection in BreakPoint server:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception in BreakPoint server:', err);
});

startServer().catch((err) => {
  console.error('Failed to start BreakPoint server:', err);
  process.exit(1);
});

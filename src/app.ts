import './env';
import express from 'express';
import fs from 'fs';
import path from 'path';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';

import authRoutes from './routes/auth';
import userRoutes from './routes/user';
import callRoutes from './routes/call';
import chatRoutes from './routes/chat';
import creditRoutes from './routes/credit';
import numberRoutes from './routes/numbers';
import paymentRoutes from './routes/payment';
import adRoutes from './routes/ads';
import voiceRoutes from './routes/voice';
import voiceTranslateRoutes from './routes/voiceTranslate';
import ttsRoutes from './routes/tts';
import translateRoutes from './routes/translate';
import sttRoutes from './routes/stt';
import fishAudioRoutes from './routes/fishAudio';
import legalRoutes from './routes/legal';
import checkPremiumStatus from './middleware/checkPremiumStatus';
import { isBurnerEnabled, mountBurner } from './burner';

const app = express();

// Required behind ngrok / reverse proxies so rate-limit & IPs work
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        "default-src": ["'self'"],
        "script-src": ["'self'", "'unsafe-inline'"],
        "style-src": ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        "font-src": ["'self'", 'https://fonts.gstatic.com', 'data:'],
        "img-src": ["'self'", 'data:'],
        "connect-src": ["'self'"],
      },
    },
  }),
);

const allowedOrigins = [
  'http://localhost:3000',
  'http://localhost:8081',
  'http://localhost:19000',
  'http://localhost:19006',
  'http://10.0.2.2:8081',
  'http://192.168.0.101:8081',
  'http://192.168.100.147:8081',
];

if (process.env.CLIENT_URL) {
  allowedOrigins.push(process.env.CLIENT_URL);
}

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(null, true);
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'ngrok-skip-browser-warning', 'X-Dummy-User-Id', 'X-Burner-User-Id'],
}));

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: 'Too many requests from this IP, please try again later.',
  validate: { xForwardedForHeader: false },
  skip: (req) => req.path === '/health',
});
app.use(limiter);

app.use(express.json({
  limit: '10mb',
  // Telnyx webhook signatures are computed over the exact raw body.
  verify: (req, _res, buf) => {
    if (req.url?.startsWith('/api/call/telnyx-')) (req as any).rawBody = buf.toString('utf8');
  },
}));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

const publicDir = path.join(__dirname, '../public');

function sendGatewayPage(_req: express.Request, res: express.Response): void {
  try {
    const htmlPath = path.join(publicDir, 'index.html');
    let html = fs.readFileSync(htmlPath, 'utf8');
    const clientUrl = JSON.stringify(process.env.CLIENT_URL || '');
    html = html.replace(
      '</head>',
      `<script>window.__LINGUA_CLIENT_URL__=${clientUrl};</script></head>`,
    );
    res.type('html').send(html);
  } catch {
    res.status(500).send('Gateway unavailable');
  }
}

// Branded gateway (replaces raw API JSON when opening the public link).
app.get('/', sendGatewayPage);
app.get('/gateway', sendGatewayPage);
app.use(express.static(publicDir));

app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'success',
    message: 'LinguaCall API is running',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/legal', legalRoutes);

if (isBurnerEnabled()) {
  mountBurner(app);
}

// Public routes (before auth)
app.use('/api/translate', translateRoutes);

// Auto-expire premium if past due
app.use('/api', checkPremiumStatus);

app.use('/api/user', userRoutes);
app.use('/api/call', callRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/credit', creditRoutes);
app.use('/api/numbers', numberRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/ads', adRoutes);
app.use('/api/voices', voiceRoutes);
app.use('/api', voiceTranslateRoutes);
app.use('/api', ttsRoutes);
app.use('/api', sttRoutes);
app.use('/api', fishAudioRoutes);
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

app.use((req, res) => {
  res.status(404).json({
    status: 'error',
    message: `Route ${req.originalUrl} not found`,
  });
});

app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Error:', err);

  res.status(err.status || 500).json({
    status: 'error',
    message: err.message || 'Internal server error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
});

export default app;

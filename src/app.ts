import express from 'express';
import path from 'path';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import dotenv from 'dotenv';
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
import checkPremiumStatus from './middleware/checkPremiumStatus';

dotenv.config();

const app = express();

app.use(helmet());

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
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: 'Too many requests from this IP, please try again later.',
});
app.use(limiter);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'success',
    message: 'LinguaCall API is running',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authRoutes);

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

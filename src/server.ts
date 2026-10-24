import './env';
import app from './app';
import { createServer } from 'http';
import { initializeSocket } from './sockets';
import { connectDB } from './config/database';
import { configureWebhooks, isTelnyxConfigured, getDefaultPhoneNumber } from './services/telnyxService';

const PORT = process.env.PORT || 5000;

const httpServer = createServer(app);
let io: ReturnType<typeof initializeSocket>;

connectDB().then(async () => {
  io = initializeSocket(httpServer);

  if (isTelnyxConfigured()) {
    console.log(`Telnyx configured: ${getDefaultPhoneNumber()}`);
    await configureWebhooks();
  } else {
    console.warn('Telnyx is NOT fully configured — set TELNYX_API_KEY and TELNYX_PHONE_NUMBER');
  }

  httpServer.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`Server running in ${process.env.NODE_ENV} mode on port ${PORT}`);
    console.log(`API available at http://localhost:${PORT}`);
    console.log(`Health check: http://localhost:${PORT}/health`);
    console.log(`WebSocket server initialized`);
  });
}).catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

process.on('unhandledRejection', (err: Error) => {
  console.error('Unhandled Promise Rejection:', err.message);
  httpServer.close(() => {
    process.exit(1);
  });
});

process.on('uncaughtException', (err: Error) => {
  console.error('Uncaught Exception:', err.message);
  process.exit(1);
});

export { io };
export default httpServer;

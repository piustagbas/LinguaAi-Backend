import './config';
import express from 'express';
import cors from 'cors';
import { mountBurner } from './index';
import { isSimulationMode } from './config';

/**
 * Standalone Burner Line server: no MongoDB, no Twilio, just the mock JSON DB
 * and Telnyx. Run with `npm run burner`, then open http://localhost:5050/burner/
 */

const PORT = Number(process.env.BURNER_PORT) || 5050;
const app = express();

app.use(cors());
app.use(express.json({ limit: '100kb' }));
app.get('/', (_req, res) => res.redirect('/burner/'));
mountBurner(app);

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[burner] Error:', err);
  res.status(500).json({ status: 'error', message: err.message || 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`Burner Line dashboard: http://localhost:${PORT}/burner/`);
  console.log(
    isSimulationMode()
      ? 'Telnyx: SIMULATION mode (set TELNYX_API_KEY in .env to send real SMS/calls)'
      : 'Telnyx: LIVE mode, real SMS/calls will be sent',
  );
});

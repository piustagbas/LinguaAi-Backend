import '../env';
import path from 'path';

/**
 * Burner Line configuration.
 *
 * All secrets live in the backend `.env` file (see `.env.example`):
 *   TELNYX_API_KEY          Telnyx API v2 key (Mission Control > API Keys)
 *   TELNYX_MESSAGING_PROFILE_ID  Optional; only needed if your numbers aren't attached to a profile
 *   TELNYX_CONNECTION_ID    Call Control App ID, required for outbound calls
 *   TELNYX_NUMBER_US / _CA / _UK  Real numbers you own on Telnyx (E.164) that replace the mock lines
 *   BURNER_PORT             Port for the standalone server (default 5050)
 */

export const TRIAL_CREDITS = 10;

/** Project root works from both `src/burner` (ts-node) and `dist/burner` (compiled). */
const PROJECT_ROOT = path.resolve(__dirname, '../..');

export const DB_FILE = path.join(PROJECT_ROOT, 'data', 'burner-db.json');
export const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public', 'burner');

export const telnyxConfig = {
  apiKey: process.env.TELNYX_API_KEY || '',
  messagingProfileId: process.env.TELNYX_MESSAGING_PROFILE_ID || undefined,
  connectionId: process.env.TELNYX_CONNECTION_ID || '',
};

/**
 * Without an API key the module runs in simulation mode: credits are still
 * enforced, but nothing is sent over the phone network.
 */
export const isSimulationMode = (): boolean => !telnyxConfig.apiKey;

export const realNumberOverrides: Record<string, string | undefined> = {
  US: process.env.TELNYX_NUMBER_US,
  CA: process.env.TELNYX_NUMBER_CA,
  UK: process.env.TELNYX_NUMBER_UK,
};

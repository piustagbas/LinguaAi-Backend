import { saveUser } from './db';
import { BurnerUser } from './types';

/**
 * Free-trial rules for real-network (cellular) actions:
 *   - Premium users are never charged.
 *   - Trial users spend 1 credit per SMS or call.
 *   - At 0 credits, real-network actions are blocked with TRIAL_EXHAUSTED.
 * App-to-app chat never goes through here, so it stays free.
 */

export const TRIAL_EXHAUSTED = 'TRIAL_EXHAUSTED';

export const canUseRealNetwork = (user: BurnerUser): boolean => user.isPremium || user.trialCredits > 0;

/**
 * Takes the credit *before* the async Telnyx call so two quick requests can't
 * both spend the last credit. Returns a refund callback for failed sends.
 */
export function reserveCredit(user: BurnerUser): () => void {
  if (user.isPremium) return () => {};

  user.trialCredits -= 1;
  saveUser(user);

  return () => {
    user.trialCredits += 1;
    saveUser(user);
  };
}

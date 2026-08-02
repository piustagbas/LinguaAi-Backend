import Transaction from '../models/Transaction';

const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY;
const COINBASE_COMMERCE_API_KEY = process.env.COINBASE_COMMERCE_API_KEY;
const BITPAY_API_KEY = process.env.BITPAY_API_KEY;

const CREDIT_PACKAGES = [
  { credits: 100, price: 4.99, label: 'Starter' },
  { credits: 500, price: 19.99, label: 'Popular' },
  { credits: 1200, price: 39.99, label: 'Pro' },
  { credits: 3000, price: 79.99, label: 'Business' },
];

const PREMIUM_PRICE = 3.00;

export interface PaymentResult {
  success: boolean;
  transactionId?: string;
  credits?: number;
  isPremium?: boolean;
  error?: string;
}

function getStripe(): any {
  if (!STRIPE_SECRET_KEY) return null;
  const Stripe = require('stripe');
  return new Stripe(STRIPE_SECRET_KEY);
}

export async function createStripePaymentIntent(
  amount: number,
  currency: string = 'usd',
  metadata: Record<string, string> = {},
): Promise<{ clientSecret: string; paymentIntentId: string }> {
  const stripe = getStripe();
  if (!stripe) {
    const mockId = `pi_mock_${Date.now()}`;
    return {
      clientSecret: `${mockId}_secret_mock`,
      paymentIntentId: mockId,
    };
  }

  const paymentIntent = await stripe.paymentIntents.create({
    amount: Math.round(amount * 100),
    currency,
    metadata,
    automatic_payment_methods: { enabled: true },
  });

  return {
    clientSecret: paymentIntent.client_secret,
    paymentIntentId: paymentIntent.id,
  };
}

export async function confirmStripePayment(
  paymentIntentId: string,
): Promise<{ confirmed: boolean; metadata: Record<string, string> }> {
  const stripe = getStripe();
  if (!stripe) return { confirmed: true, metadata: {} };

  const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);

  return {
    confirmed: paymentIntent.status === 'succeeded',
    metadata: paymentIntent.metadata || {},
  };
}

export async function purchaseCreditsStripe(
  userId: string,
  packageId: number,
): Promise<PaymentResult> {
  try {
    const pkg = CREDIT_PACKAGES[packageId];
    if (!pkg) return { success: false, error: 'Invalid package' };

    const { clientSecret, paymentIntentId } = await createStripePaymentIntent(
      pkg.price,
      'usd',
      { userId, type: 'credit_purchase', credits: pkg.credits.toString() },
    );

    await Transaction.create({
      userId,
      type: 'stripe',
      amount: pkg.price,
      status: 'pending',
      description: `Purchase ${pkg.credits} credits (${pkg.label})`,
      paymentId: paymentIntentId,
    });

    return {
      success: true,
      transactionId: paymentIntentId,
      credits: pkg.credits,
    };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function purchasePremiumStripe(userId: string): Promise<PaymentResult> {
  try {
    const { clientSecret, paymentIntentId } = await createStripePaymentIntent(
      PREMIUM_PRICE,
      'usd',
      { userId, type: 'premium_purchase' },
    );

    await Transaction.create({
      userId,
      type: 'stripe',
      amount: PREMIUM_PRICE,
      status: 'pending',
      description: 'Premium subscription',
      paymentId: paymentIntentId,
    });

    return {
      success: true,
      transactionId: paymentIntentId,
      isPremium: true,
    };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function createCryptoCharge(
  userId: string,
  type: 'credits' | 'premium',
  packageId?: number,
): Promise<{ chargeUrl: string; chargeId: string }> {
  if (process.env.COINBASE_COMMERCE_API_KEY) {
    return createCoinbaseCharge(userId, type, packageId);
  }
  if (process.env.BITPAY_API_KEY) {
    return createBitPayInvoice(userId, type, packageId);
  }
  throw new Error('No crypto payment provider configured');
}

async function createCoinbaseCharge(
  userId: string,
  type: 'credits' | 'premium',
  packageId?: number,
): Promise<{ chargeUrl: string; chargeId: string }> {
  const price = type === 'premium' ? PREMIUM_PRICE : (packageId !== undefined ? CREDIT_PACKAGES[packageId]?.price || 4.99 : 4.99);
  const name = type === 'premium' ? 'Premium Subscription' : `${packageId !== undefined ? CREDIT_PACKAGES[packageId]?.label : 'Starter'} Credits`;
  const description = type === 'premium' ? 'LinguaAICall Premium' : `Purchase ${packageId !== undefined ? CREDIT_PACKAGES[packageId]?.credits : 100} credits`;

  const res = await fetch('https://api.commerce.coinbase.com/charges', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CC-Api-Key': COINBASE_COMMERCE_API_KEY!,
      'X-CC-Version': '2018-03-22',
    },
    body: JSON.stringify({
      name,
      description,
      pricing_type: 'fixed_price',
      local_price: { amount: price.toFixed(2), currency: 'USD' },
      metadata: { userId, type },
    }),
  });

  const data: any = await res.json();
  return {
    chargeUrl: data?.data?.hosted_url || '',
    chargeId: data?.data?.id || '',
  };
}

async function createBitPayInvoice(
  userId: string,
  type: 'credits' | 'premium',
  packageId?: number,
): Promise<{ chargeUrl: string; chargeId: string }> {
  const price = type === 'premium' ? PREMIUM_PRICE : (packageId !== undefined ? CREDIT_PACKAGES[packageId]?.price || 4.99 : 4.99);

  const res = await fetch('https://bitpay.com/invoices', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Accept-Version': '2.0.0',
      'x-api-key': BITPAY_API_KEY!,
    },
    body: JSON.stringify({
      price: price.toFixed(2),
      currency: 'USD',
      notificationURL: `${process.env.SERVER_URL}/api/payments/bitpay-webhook`,
      extendedNotifications: true,
      buyer: { user: userId },
    }),
  });

  const data: any = await res.json();
  return {
    chargeUrl: data?.data?.url || '',
    chargeId: data?.data?.id || '',
  };
}

export async function verifyCoinbaseCharge(chargeId: string): Promise<{
  confirmed: boolean;
  metadata: Record<string, string>;
}> {
  const res = await fetch(`https://api.commerce.coinbase.com/charges/${chargeId}`, {
    headers: {
      'X-CC-Api-Key': COINBASE_COMMERCE_API_KEY!,
      'X-CC-Version': '2018-03-22',
    },
  });

  const data: any = await res.json();
  const timeline = data?.data?.timeline || [];
  const confirmed = timeline.some((t: any) => t.status === 'COMPLETED');

  return {
    confirmed,
    metadata: data?.data?.metadata || {},
  };
}

export { CREDIT_PACKAGES, PREMIUM_PRICE };

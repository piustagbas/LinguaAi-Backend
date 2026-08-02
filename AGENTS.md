# LinguaAICall Backend — Full Stack Implementation

## Project Structure

```
src/
├── app.ts                          # Express app setup (middleware, routes, error handling)
├── server.ts                       # HTTP server + Socket.IO initialization
├── config/
│   └── database.ts                 # MongoDB/Mongoose connection
├── controllers/
│   ├── authController.ts           # Register, login, OTP, Google/Apple sign-in, password reset
│   ├── callController.ts           # Initiate/end calls, Twilio webhooks, call history
│   ├── chatController.ts           # Get chats, messages, send messages
│   ├── creditController.ts         # Get credits, transaction history, ad rewards
│   ├── numberController.ts         # Add/switch/remove virtual numbers
│   ├── paymentController.ts        # Stripe + Crypto payments, webhooks
│   └── userController.ts           # Get/update profile
├── middleware/
│   ├── auth.ts                     # JWT protect + optional auth
│   ├── checkCredits.ts             # Block if credits <= 0 and not premium
│   ├── checkPremiumFeature.ts      # Block if not premium and trial expired
│   └── checkTrialStatus.ts         # Auto-expire trial after 48h
├── models/
│   ├── User.ts                     # email, password, credits, trial, premium, numbers[]
│   ├── Message.ts                  # senderId, receiverNumber, message, translatedMessage
│   ├── Transaction.ts              # userId, type, amount, status, creditsBefore/After
│   └── Call.ts                     # userId, caller/receiver, status, duration, cost
├── routes/
│   ├── auth.ts                     # POST /auth/register, /login, /verify-otp, /google, /apple
│   ├── ads.ts                      # POST /ads/reward
│   ├── call.ts                     # GET/POST /call, /call/initiate, /call/:id/end
│   ├── chat.ts                     # GET /chat, GET /chat/:number, POST /chat/send
│   ├── credit.ts                   # GET /credit, /credit/transactions
│   ├── numbers.ts                  # GET /numbers/available, /mine, POST /add, /switch, /remove
│   ├── payment.ts                  # GET /packages, POST /stripe, /crypto, webhooks
│   └── user.ts                     # GET/PUT /user/profile
├── services/
│   ├── paymentService.ts           # Stripe intents, Coinbase/BitPay charges
│   ├── translationService.ts       # Google Translate, DeepL, fallback API
│   └── twilioService.ts            # Purchase numbers, initiate/end calls, TwiML generation
├── sockets/
│   └── index.ts                    # Socket.IO: send_message, typing, mark_read
└── utils/
    └── emailService.ts             # Nodemailer (OTP, password reset, welcome)
```

## API Endpoints

### Auth
- `POST /api/auth/register` — Create account (gets trial + virtual number)
- `POST /api/auth/login` — JWT login
- `POST /api/auth/verify-otp` — Verify email
- `POST /api/auth/resend-otp` — Resend verification code
- `POST /api/auth/forgot-password` — Send reset code
- `POST /api/auth/reset-password` — Reset with code
- `POST /api/auth/google` — Google Sign-In
- `POST /api/auth/apple` — Apple Sign-In
- `POST /api/auth/assign-voip` — Assign initial VoIP number

### User
- `GET /api/user/profile` — Get profile
- `PUT /api/user/profile` — Update name/languages

### Numbers
- `GET /api/numbers/available` — Search available Twilio numbers
- `GET /api/numbers/mine` — List my numbers
- `POST /api/numbers/add` — Purchase & assign number
- `POST /api/numbers/switch` — Switch active number
- `POST /api/numbers/remove` — Remove number (premium+)

### Calls
- `GET /api/call` — Call history (paginated)
- `POST /api/call/initiate` — Initiate call (deducts credits)
- `POST /api/call/:callId/end` — End call
- `POST /api/call/twilio-voice` — Twilio Voice webhook (TwiML)
- `POST /api/call/twilio-status` — Twilio status callback

### Chat
- `GET /api/chat` — List conversations
- `GET /api/chat/:contactNumber` — Get messages
- `POST /api/chat/send` — Send message (with translation)

### Credits
- `GET /api/credit` — Get credit balance + trial status
- `GET /api/credit/transactions` — Transaction history

### Ads
- `POST /api/ads/reward` — Watch ad, earn 0.020 credits

### Payments
- `GET /api/payments/packages` — Available credit packages
- `POST /api/payments/stripe` — Create Stripe payment intent
- `POST /api/payments/stripe/confirm` — Confirm Stripe payment
- `POST /api/payments/crypto` — Create Coinbase/BitPay charge
- `POST /api/payments/crypto/confirm` — Confirm crypto payment
- `POST /api/payments/stripe-webhook` — Stripe webhook

## Socket.IO Events

- `send_message` — Client emits `{ receiverNumber, message, sourceLanguage?, targetLanguage? }`
- `receive_message` — Server emits translated message to recipient
- `typing` / `stop_typing` — Typing indicators
- `mark_read` — Mark messages as read
- `message_sent` — Confirmation to sender
- `error` — Error messages
- `messages_read` — Read receipt

## Key Features

### Trial System
- Activated on signup, lasts 48 hours
- `checkTrialStatus` middleware auto-expires on any request
- `checkPremiumFeature` middleware blocks if trial expired and not premium

### Auto-Mute / Voice Translation Pipeline
- Call audio → Twilio Media Streams (WebSocket) → STT → Translation → TTS → Back into call
- TwiML `generateTwimlStream()` sets up bidirectional audio streaming
- Speech recognition via `expo-speech-recognition` on the client side

### Credit System
- Deducted per: call minute (0.05), message (0.01), translation (0.001/char)
- Ads reward 0.020 credits per view
- Premium users bypass all credit checks

### Payment Methods
- **Stripe**: Credit/debit cards, Apple Pay
- **Crypto**: Coinbase Commerce, BitPay

## Environment Variables

```
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb://localhost:27017/lingua_call
JWT_SECRET=your_jwt_secret
JWT_EXPIRES_IN=7d

EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_USER=your_email@gmail.com
EMAIL_PASSWORD=your_app_password

TWILIO_ACCOUNT_SID=your_twilio_sid
TWILIO_AUTH_TOKEN=your_twilio_token
TWILIO_PHONE_NUMBER=+1234567890

GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_ID_IOS=your_google_ios_client_id
GOOGLE_CLIENT_ID_ANDROID=your_google_android_client_id
APPLE_CLIENT_ID=your_apple_service_id

GOOGLE_TRANSLATE_API_KEY=your_google_api_key
DEEPL_API_KEY=your_deepl_api_key

STRIPE_SECRET_KEY=sk_test_...
COINBASE_COMMERCE_API_KEY=your_coinbase_key
BITPAY_API_KEY=your_bitpay_key

SERVER_URL=http://localhost:5000
WSS_URL=wss://localhost:5000
CLIENT_URL=http://localhost:3000
```

import dotenv from 'dotenv';

dotenv.config();

// Render injects the public https URL. Use it when SERVER_URL is not set.
if (!process.env.SERVER_URL && process.env.RENDER_EXTERNAL_URL) {
  process.env.SERVER_URL = process.env.RENDER_EXTERNAL_URL;
}

// Real-time media streams need a public wss URL derived from the https server URL.
if (!process.env.WSS_URL && process.env.SERVER_URL) {
  process.env.WSS_URL = process.env.SERVER_URL.replace(/^http/, 'ws');
}

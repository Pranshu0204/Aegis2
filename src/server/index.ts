import { loadEnv } from './config/env.js';
import { loadModelConfig } from './config/models.js';
import { createApp } from './app.js';
import { createOpenRouterClient } from './services/openrouter.js';

const env = loadEnv();
const models = loadModelConfig(env);
const client = env.OPENROUTER_API_KEY ? createOpenRouterClient(env.OPENROUTER_API_KEY, env.SITE_URL) : undefined;
const server = createApp({ authToken: env.GATEWAY_AUTH_TOKEN, client, models }).listen(env.PORT, env.HOST, () =>
  console.log(JSON.stringify({ msg: 'aegis gateway listening', host: env.HOST, port: env.PORT })),
);
server.headersTimeout = 10_000;
server.requestTimeout = 30_000;
server.setTimeout(90_000); // idle-socket cap; above the 70s per-request model budget

process.on('unhandledRejection', (e) => {
  console.error(JSON.stringify({ msg: 'unhandledRejection', name: (e as Error)?.name }));
  process.exit(1);
});

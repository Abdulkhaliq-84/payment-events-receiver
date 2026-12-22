import { createApp } from './app.js';

const app = await createApp();
await app.listen(process.env.PORT ?? 8080, '0.0.0.0');

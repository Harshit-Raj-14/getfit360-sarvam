import app from './tryApp';
import { existsSync } from 'node:fs';
import path from 'node:path';
import express from 'express';

// The website with "Try it" working, on this computer: npm run try
const PORT = Number(process.env.TRY_PORT ?? 8090);
app.use(express.static(path.resolve(process.cwd(), '../website'), { extensions: ['html'] }));
app.listen(PORT, '127.0.0.1', () => console.log(`Try it: http://localhost:${PORT}/try`));

// The app itself in its guest version, once it is built: npm run build:guest in frontend/
const guest = path.resolve(process.cwd(), '../frontend/dist-guest');
if (existsSync(guest)) {
  const site = express();
  site.use((req, res, next) => (req.path.startsWith('/api/') ? app(req, res, next) : next()));
  site.use(express.static(guest));
  site.use((_req, res) => res.sendFile(path.join(guest, 'index.html')));
  site.listen(PORT + 1, '127.0.0.1', () => console.log(`App:    http://localhost:${PORT + 1}`));
}

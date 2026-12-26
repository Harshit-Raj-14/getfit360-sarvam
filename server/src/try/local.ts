import app from './tryApp';
import path from 'node:path';
import express from 'express';

// The website with "Try it" working, on this computer: npm run try
// The app itself is there too, at /app, once it is built: npm run build:guest in frontend/
const PORT = Number(process.env.TRY_PORT ?? 8090);
const guest = path.resolve(process.cwd(), '../frontend/dist-guest');
app.use('/app', express.static(guest), (_req, res) => res.sendFile(path.join(guest, 'index.html')));
app.use(express.static(path.resolve(process.cwd(), '../website'), { extensions: ['html'] }));
app.listen(PORT, '127.0.0.1', () => console.log(`Try it: http://localhost:${PORT}/try\nApp:    http://localhost:${PORT}/app`));

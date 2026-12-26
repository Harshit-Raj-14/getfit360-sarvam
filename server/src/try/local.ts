import app from './tryApp';
import path from 'node:path';
import express from 'express';

// The website with "Try it" working, on this computer: npm run try
const PORT = Number(process.env.TRY_PORT ?? 8090);
app.use(express.static(path.resolve(process.cwd(), '../website'), { extensions: ['html'] }));
app.listen(PORT, '127.0.0.1', () => console.log(`Try it: http://localhost:${PORT}/try`));

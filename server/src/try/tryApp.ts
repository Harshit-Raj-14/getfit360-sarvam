import './standaloneEnv';
import express from 'express';
import { errorHandler, notFoundHandler } from '../lib/errors';
import appRoutes from './appRoutes';
import tryRoutes from './tryRoutes';

/** The API of the "Try it" page and of the guest app: Sarvam only, no database. */
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use('/api/try', express.json({ limit: '4mb' }), tryRoutes);
app.use('/api/v1/ai', express.json({ limit: '4mb' }), appRoutes);
app.use('/api', notFoundHandler, errorHandler);

export default app;

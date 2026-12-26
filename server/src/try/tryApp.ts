import './standaloneEnv';
import express from 'express';
import { errorHandler, notFoundHandler } from '../lib/errors';
import tryRoutes from './tryRoutes';

/** The "Try it" API by itself: Sarvam only, no database. */
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use('/api/try', express.json({ limit: '4mb' }), tryRoutes);
app.use('/api', notFoundHandler, errorHandler);

export default app;

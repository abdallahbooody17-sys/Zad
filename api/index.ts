import 'dotenv/config';
import express from 'express';
import { createApiRouter } from '../server/app.ts';

const app = express();
app.set('trust proxy', 1);
const apiRouter = createApiRouter();
app.use('/api', apiRouter);
app.use('/', apiRouter);

export default app;

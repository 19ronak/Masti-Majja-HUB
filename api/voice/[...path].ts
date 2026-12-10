import express from 'express';
import {createVoiceRouter} from '../../server/voiceTranscribe.ts';

const app = express();
app.disable('x-powered-by');
app.use(createVoiceRouter());

export default app;

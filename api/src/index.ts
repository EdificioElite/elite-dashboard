import { config, validateConfig } from './config';
import { logger } from './lib/logger';
import { createApp } from './app';

validateConfig();

const app = createApp();

app.listen(config.port, () => {
  logger.info({ port: config.port }, 'API running');
});

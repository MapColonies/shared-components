import type { StorybookConfig } from '@storybook/react-vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { createLogger } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const logger = createLogger();
const originalWarning = logger.warn;
logger.warn = (msg, options) => {
  if (msg.includes('node_modules') && msg.includes('?inline')) return;
  originalWarning(msg, options);
};

const config: StorybookConfig = {
  addons: [],
  framework: {
    name: '@storybook/react-vite',
    options: {},
  },
  staticDirs: ['../public'],
  stories: [],
  viteFinal: async (config) => {
    return {
      ...config,
      customLogger: logger,
      resolve: {
        ...config.resolve,
        alias: {
          ...(config.resolve?.alias as Record<string, string> | undefined),
          // the hoisted tslib is v1, rmwc needs v2 helpers (__spreadArray)
          tslib: path.resolve(__dirname, '../packages/react-ui-components/node_modules/tslib/tslib.es6.js'),
        },
      },
    };
  },
};

export default config;

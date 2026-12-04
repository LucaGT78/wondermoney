/**
 * Sends the AI SDK's warnings to the API's logger.
 *
 * By default the SDK prints them with `process.emitWarning`, which Node writes through
 * `console.error`, and Sentry's console capture turns every one into an error issue (a model
 * that ignores `temperature`, a deprecated SDK call). They are configuration notes, not failures,
 * so they belong in the log at warn level, which reaches Sentry Logs without opening an issue.
 *
 * The SDK calls the `AI_SDK_LOG_WARNINGS` hook for every warning it would print, deprecations
 * included, and skips its own once-per-code deduplication; deprecations are deduplicated here
 * instead, so a deprecated option on a hot path logs once per process.
 */

import type { LogWarningsFunction, Warning } from 'ai';

import defaultLogger from '@utils/logger';

interface WarnLogger {
  warn: (context: object, message: string) => void;
}

/** Installs the hook for this process. The API server and the worker each call it at startup. */
export function routeAiSdkWarningsToLogger(logger: WarnLogger = defaultLogger): void {
  globalThis.AI_SDK_LOG_WARNINGS = createAiSdkWarningLogger(logger);
}

function createAiSdkWarningLogger(logger: WarnLogger): LogWarningsFunction {
  const loggedDeprecations = new Set<string>();

  return ({ model, provider, warnings }) => {
    for (const warning of warnings) {
      if (warning.type === 'deprecated') {
        const key = `${provider ?? ''}\u0000${warning.setting}`;
        if (loggedDeprecations.has(key)) continue;
        loggedDeprecations.add(key);
      }
      const source = provider != null && model != null ? ` (${provider} / ${model})` : '';
      logger.warn({ aiSdkWarning: warning, model, provider }, `AI SDK warning${source}: ${describeWarning(warning)}`);
    }
  };
}

function describeWarning(warning: Warning): string {
  switch (warning.type) {
    case 'compatibility':
      return `The feature "${warning.feature}" is used in a compatibility mode.${warning.details ? ` ${warning.details}` : ''}`;
    case 'deprecated':
      return `Deprecated: "${warning.setting}". ${warning.message}`;
    case 'other':
      return warning.message;
    case 'unsupported':
      return `The feature "${warning.feature}" is not supported.${warning.details ? ` ${warning.details}` : ''}`;
  }
}

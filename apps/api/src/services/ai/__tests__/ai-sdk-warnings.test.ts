import { jsonSchema } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The AI SDK prints its warnings with `process.emitWarning`, which Node writes through
 * `console.error`, and Sentry turns console errors into issues. The API routes them to its logger
 * at warn level instead.
 */

const schema = jsonSchema({ additionalProperties: false, properties: { answer: { type: 'string' } }, required: ['answer'], type: 'object' });

const completion = {
  choices: [{ finish_reason: 'stop', index: 0, message: { content: '{"answer":"ok"}', role: 'assistant' } }],
  created: 0,
  id: 'chatcmpl-1',
  model: 'gpt-5.4-nano',
  object: 'chat.completion',
  usage: { completion_tokens: 5, prompt_tokens: 20, total_tokens: 25 },
};

describe('AI SDK warnings', () => {
  beforeEach(() => {
    vi.resetModules();
    // Captures the original value so `unstubAllGlobals` restores it after the hook replaces it.
    vi.stubGlobal('AI_SDK_LOG_WARNINGS', undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('go to the logger at warn level, not to process warnings', async () => {
    vi.stubEnv('AZURE_OPENAI_API_KEY', 'azure-key');
    vi.stubEnv('AZURE_OPENAI_API_VERSION', '2024-08-01-preview');
    vi.stubEnv('AZURE_OPENAI_ENDPOINT', 'https://example.openai.azure.com');
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(completion), { headers: { 'content-type': 'application/json' } }))));
    const emitWarning = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    const logger = { warn: vi.fn() };
    const { routeAiSdkWarningsToLogger } = await import('../ai-sdk-warnings');
    const { completeJson } = await import('../complete-json');
    routeAiSdkWarningsToLogger(logger);

    // What the monthly story sends: a temperature, which reasoning models do not support.
    await completeJson({ azureDeployment: 'gpt-5.4-nano', feature: 'monthlyStory', schema, temperature: 0.4, user: 'polish this' });

    expect(emitWarning).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ aiSdkWarning: expect.objectContaining({ feature: 'temperature', type: 'unsupported' }), model: 'gpt-5.4-nano', provider: 'azure.chat' }),
      expect.stringContaining('The feature "temperature" is not supported.'),
    );
  });

  it('log a deprecation once per process, like the SDK, and every other warning each time', async () => {
    const logger = { warn: vi.fn() };
    const { routeAiSdkWarningsToLogger } = await import('../ai-sdk-warnings');
    routeAiSdkWarningsToLogger(logger);
    const log = globalThis.AI_SDK_LOG_WARNINGS;
    if (typeof log !== 'function') throw new Error('the warning hook is not installed');

    for (let call = 0; call < 2; call++) {
      log({ model: 'm', provider: 'p', warnings: [{ message: 'Use generateText.', setting: 'generateObject', type: 'deprecated' }] });
      log({ model: 'm', provider: 'p', warnings: [{ message: 'Tool calls are slow here.', type: 'other' }] });
    }

    expect(logger.warn.mock.calls.map(([, message]) => message as string)).toEqual([
      'AI SDK warning (p / m): Deprecated: "generateObject". Use generateText.',
      'AI SDK warning (p / m): Tool calls are slow here.',
      'AI SDK warning (p / m): Tool calls are slow here.',
    ]);
  });
});

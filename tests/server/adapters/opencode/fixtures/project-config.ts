export function opencodeModelConfig(baseURL: string) {
  return {
    model: 'fixture/probe',
    small_model: 'fixture/probe',
    providers: {
      fixture: {
        package: '@opencode/ai/providers/openai-compatible',
        settings: { baseURL, apiKey: 'fixture' },
        models: {
          probe: {
            name: 'probe',
            capabilities: { tools: true, input: ['text'], output: ['text'] },
            limit: { context: 1000000, output: 4096 }
          }
        }
      }
    }
  }
}

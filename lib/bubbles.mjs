export const MODELS = Object.freeze({
  openai: ['gpt-4o-mini', 'gpt-4.1-mini'],
  anthropic: ['claude-haiku-4-5-20251001'],
});
export const initialOptions = {
  provider: 'openai',
  model: MODELS.openai[0],
  ownerOn: true,
  publicOn: false,
  includeCounts: false,
  tone: 'friendly',
  publicNotes: '',
  ownerNotes: '',
  ownerLimit: 100,
  publicLimit: 40,
};

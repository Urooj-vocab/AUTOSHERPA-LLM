(async () => {
  try {
    const { GoogleGenerativeAI } = require('@google/generative-ai');
    require('dotenv').config();
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      console.error('No GEMINI_API_KEY in env');
      process.exit(1);
    }
    const genAI = new GoogleGenerativeAI(apiKey);
    const models = await genAI.listModels();
    if (!models || !models.models) {
      console.error('No models returned');
      process.exit(1);
    }
    console.log('Available models:');
    for (const m of models.models) {
      console.log(`- ${m.name}    methods: ${m.supportedMethods ? m.supportedMethods.join(',') : 'unknown'}`);
    }
  } catch (e) {
    console.error('Error listing models:', e);
    process.exit(1);
  }
})();
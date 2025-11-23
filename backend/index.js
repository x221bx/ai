const path = require('path');
const express = require('express');
const cors = require('cors');
const OpenAI = require('openai');
const { HfInference } = require('@huggingface/inference');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const Anthropic = require('@anthropic-ai/sdk');
const nodemailer = require('nodemailer');
const schedule = require('node-schedule');

// Simple RAG storage
let documents = []; // { text, embedding }

// Load environment files: `.env` (defaults) then `.env.local` (overrides) when present.
const fs = require('fs');
const envPath = path.resolve(__dirname, '.env');
const envLocalPath = path.resolve(__dirname, '.env.local');
if (fs.existsSync(envPath)) {
  require('dotenv').config({ path: envPath });
}
if (fs.existsSync(envLocalPath)) {
  require('dotenv').config({ path: envLocalPath });
}

const app = express();

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

const deepseek = new OpenAI({
  apiKey: process.env.DEEPSEEK_API_KEY,
  baseURL: 'https://api.deepseek.com',
});

const grok = new OpenAI({
  apiKey: process.env.GROK_API_KEY,
  baseURL: 'https://api.x.ai/v1',
});

const openrouter = new OpenAI({
  apiKey: process.env.OPENROUTER_API_KEY,
  baseURL: 'https://openrouter.ai/api/v1',
});

const hf = new HfInference(process.env.HF_API_KEY);

const genAI = new GoogleGenerativeAI(process.env.GOOGLE_API_KEY);

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

app.post('/api/chat', async (req, res) => {
  const { messages, model, provider } = req.body;

  if (!Array.isArray(messages)) {
    return res.status(400).json({ error: 'Messages must be an array.' });
  }
  if (messages.length === 0) {
    return res.status(400).json({ error: 'At least one message is required.' });
  }

  const selectedProvider = provider || 'openai';
  const providerKeyMap = {
    openai: 'OPENAI_API_KEY',
    google: 'GOOGLE_API_KEY',
    anthropic: 'ANTHROPIC_API_KEY',
    huggingface: 'HF_API_KEY',
    deepseek: 'DEEPSEEK_API_KEY',
    grok: 'GROK_API_KEY',
    openrouter: 'OPENROUTER_API_KEY',
  };
  const requiredKey = providerKeyMap[selectedProvider];
  if (requiredKey && !process.env[requiredKey]) {
    return res.status(400).json({ error: `${requiredKey} is not set on the server.` });
  }

  console.log('Request received:', {
    provider: selectedProvider,
    model,
    messageCount: messages.length,
  });
  try {
    if (selectedProvider === 'huggingface') {
      // For simplicity, use text generation with a chat model
      const prompt = messages.map(m => `${m.role}: ${m.content}`).join('\n') + '\nassistant:';
      const result = await hf.textGeneration({
        model: model || 'microsoft/DialoGPT-medium',
        inputs: prompt,
        parameters: { max_new_tokens: 100 },
      });
      res.json({ response: result.generated_text.split('assistant:').pop().trim() });
    } else if (selectedProvider === 'google') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model || 'gemini-1.5-flash'}:generateContent?key=${process.env.GOOGLE_API_KEY}`;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            parts: [{ text: messages[messages.length - 1].content }]
          }]
        }),
      });
      const data = await response.json();
      if (data.candidates && data.candidates[0]) {
        res.json({ response: data.candidates[0].content.parts[0].text });
      } else {
        throw new Error(data.error?.message || 'Google API error');
      }
    } else if (selectedProvider === 'anthropic') {
      const msg = await anthropic.messages.create({
        model: model || 'claude-3-haiku-20240307',
        max_tokens: 1000,
        messages: messages.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
      });
      res.json({ response: msg.content[0].text });
    } else if (selectedProvider === 'deepseek') {
      const completion = await deepseek.chat.completions.create({
        model: model || 'deepseek-chat',
        messages: messages,
      });
      res.json({ response: completion.choices[0].message.content });
    } else if (selectedProvider === 'grok') {
      const completion = await grok.chat.completions.create({
        model: model || 'grok-beta',
        messages: messages,
      });
      res.json({ response: completion.choices[0].message.content });
    } else if (selectedProvider === 'openrouter') {
      const completion = await openrouter.chat.completions.create({
        model: model || 'microsoft/wizardlm-2-8x22b',
        messages: messages,
      });
      res.json({ response: completion.choices[0].message.content });
    } else if (selectedProvider === 'ollama') {
      const prompt = messages.map(m => `${m.role}: ${m.content}`).join('\n') + '\nassistant:';
      const response = await fetch('http://localhost:11434/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: model || 'llama2', prompt, stream: false }),
      });
      const data = await response.json();
      res.json({ response: data.response });
    } else {
      const completion = await openai.chat.completions.create({
        model: model || 'gpt-4o-mini',
        messages: messages.map(m => ({
          role: m.role,
          content: Array.isArray(m.content) ? m.content : m.content
        })),
      });
      res.json({ response: completion.choices[0].message.content });
    }
  } catch (error) {
    console.error('API Error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/generate-image', async (req, res) => {
  const { prompt, model = 'dall-e-3', size = '1024x1024' } = req.body;

  if (!prompt) {
    return res.status(400).json({ error: 'Prompt is required.' });
  }

  if (!process.env.OPENAI_API_KEY) {
    return res.status(400).json({ error: 'OPENAI_API_KEY is not set.' });
  }

  try {
    const response = await openai.images.generate({
      model: model,
      prompt: prompt,
      size: size,
      n: 1,
    });
    res.json({ imageUrl: response.data[0].url });
  } catch (error) {
    console.error('Image Generation Error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/reminder', async (req, res) => {
  const { message, email } = req.body;

  if (!message || !email) {
    return res.status(400).json({ error: 'Message and email are required.' });
  }

  try {
    // Use OpenRouter for parsing (since OpenAI key might be invalid)
    const extraction = await openrouter.chat.completions.create({
      model: 'microsoft/wizardlm-2-8x22b',
      messages: [
        { role: 'system', content: 'Extract the task and the date/time from the reminder message. Return in JSON format: { "task": "string", "datetime": "ISO string" }' },
        { role: 'user', content: message }
      ],
    });
    const { task, datetime } = JSON.parse(extraction.choices[0].message.content);

    const reminderTime = new Date(datetime);

    if (reminderTime <= new Date()) {
      return res.status(400).json({ error: 'Reminder time must be in the future.' });
    }

    // Schedule the email
    schedule.scheduleJob(reminderTime, () => {
      transporter.sendMail({
        from: process.env.EMAIL_USER,
        to: email,
        subject: 'Reminder',
        text: `Reminder: ${task}`,
      });
    });

    res.json({ success: true, message: 'Reminder set.' });
  } catch (error) {
    console.error('Reminder Error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/embed', async (req, res) => {
  const { text } = req.body;

  if (!text) {
    return res.status(400).json({ error: 'Text is required.' });
  }

  try {
    const response = await openai.embeddings.create({
      model: 'text-embedding-3-small',
      input: text,
    });
    res.json({ embedding: response.data[0].embedding });
  } catch (error) {
    console.error('Embedding Error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/fine-tune', async (req, res) => {
  const { model = 'gpt-3.5-turbo', training_file } = req.body;

  if (!training_file) {
    return res.status(400).json({ error: 'Training file ID is required.' });
  }

  try {
    const fineTune = await openai.fineTuning.jobs.create({
      training_file: training_file,
      model: model,
    });
    res.json({ fineTuneId: fineTune.id, status: fineTune.status });
  } catch (error) {
    console.error('Fine-tune Error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/upload-doc', async (req, res) => {
  const { text } = req.body;

  if (!text) {
    return res.status(400).json({ error: 'Text is required.' });
  }

  try {
    const response = await openai.embeddings.create({
      model: 'text-embedding-3-small',
      input: text,
    });
    const embedding = response.data[0].embedding;
    documents.push({ text, embedding });
    res.json({ message: 'Document uploaded and embedded.' });
  } catch (error) {
    console.error('Upload Doc Error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/rag-query', async (req, res) => {
  const { query } = req.body;

  if (!query) {
    return res.status(400).json({ error: 'Query is required.' });
  }

  try {
    // Embed query
    const queryResponse = await openai.embeddings.create({
      model: 'text-embedding-3-small',
      input: query,
    });
    const queryEmbedding = queryResponse.data[0].embedding;

    // Find similar documents (simple cosine similarity)
    let bestMatch = null;
    let bestScore = -1;
    for (const doc of documents) {
      const score = cosineSimilarity(queryEmbedding, doc.embedding);
      if (score > bestScore) {
        bestScore = score;
        bestMatch = doc;
      }
    }

    if (!bestMatch) {
      return res.json({ response: 'No relevant documents found.' });
    }

    // Generate answer with context
    const chatResponse = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: `Answer based on this context: ${bestMatch.text}` },
        { role: 'user', content: query }
      ],
    });

    res.json({ response: chatResponse.choices[0].message.content, context: bestMatch.text });
  } catch (error) {
    console.error('RAG Query Error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

function cosineSimilarity(a, b) {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

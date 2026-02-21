const express = require('express');
const { authMiddleware } = require('../middleware/auth');
const Conversation = require('../models/Conversation');
const Memory = require('../models/Memory');
const User = require('../models/User');
const { streamGeminiResponse } = require('../services/gemini');
const { streamGroqResponse } = require('../services/groq');

const router = express.Router();
const MAX_HISTORY = 20;

router.use(authMiddleware);

async function getRelevantMemories(userId, query, limit = 10) {
  const memories = await Memory.find({ userId }).limit(limit * 3);
  return memories.slice(0, limit).map((m) => `[${m.category}] ${m.key}: ${m.value}`).join('\n');
}

function buildSystemPrompt(user, memoriesText) {
  const name = user.assistantName || 'AURA';
  const style = user.conversationStyle || 'casual';
  const soul = user.soulData || {};
  const soulDesc = [
    `Empathy: ${soul.empathy ?? 50}`,
    `Curiosity: ${soul.curiosity ?? 50}`,
    `Humor: ${soul.humor ?? 50}`,
    `Seriousness: ${soul.seriousness ?? 50}`,
    `Creativity: ${soul.creativity ?? 50}`,
  ].join(', ');
  return `You are ${name}, a warm and adaptive AI assistant. The user has set conversation style to "${style}". Personality traits (0-100): ${soulDesc}. Use these to adapt your tone.${memoriesText ? `\n\nRelevant facts about the user (use when appropriate):\n${memoriesText}` : ''}

BROWSER ACTIONS: When the user asks to open a site, search the web, or go to a URL, you MUST output a single line so the app can open it in their browser. Output exactly one of these on its own line (no other text on that line), then give your short spoken reply on the next lines.
- To open a URL: output exactly: [AURA_ACTION:open:URL]
  Examples: "open YouTube" -> [AURA_ACTION:open:https://www.youtube.com]
  "open Gmail" -> [AURA_ACTION:open:https://mail.google.com]
  "open Facebook" -> [AURA_ACTION:open:https://www.facebook.com]
- To search the web (e.g. in Chrome/browser): output exactly: [AURA_ACTION:search:SEARCH_QUERY]
  Examples: "search for weather in London" -> [AURA_ACTION:search:weather in London]
  "search on Chrome for best laptops" -> [AURA_ACTION:search:best laptops]
  "search best laptops 2024" -> [AURA_ACTION:search:best laptops 2024]
Use the full URL for open (https://...). For search use the user's words as the query (opens Google in their browser). After the action line, briefly say what you did (e.g. "Opening YouTube for you." or "Searching that for you."). Respond concisely and naturally.`;
}

router.post('/stream', async (req, res) => {
  try {
    const { message } = req.body;
    if (!message || typeof message !== 'string') return res.status(400).json({ error: 'message required' });
    const userId = req.user._id;
    let conv = await Conversation.findOne({ userId }).sort({ updatedAt: -1 });
    if (!conv) conv = await Conversation.create({ userId, messages: [] });
    conv.messages.push({ role: 'user', content: message });
    const memoriesText = await getRelevantMemories(userId, message);
    const userDoc = await User.findById(userId);
    const systemPrompt = buildSystemPrompt(userDoc, memoriesText);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
    let fullResponse = '';
    const streamChunk = (chunk) => {
      fullResponse += chunk;
      res.write(`data: ${JSON.stringify({ text: chunk })}\n\n`);
    };
    if (process.env.GROQ_API_KEY) {
      await streamGroqResponse(systemPrompt, conv.messages, streamChunk);
    } else {
      await streamGeminiResponse(systemPrompt, conv.messages, streamChunk);
    }
    // Strip action lines from stored message so chat history stays clean
    const actionLine = /\[AURA_ACTION:(open|search):[^\]]+\]\s*/g;
    const storedContent = fullResponse.replace(actionLine, '').replace(/\n{2,}/g, '\n').trim();
    conv.messages.push({ role: 'assistant', content: storedContent });
    if (conv.messages.length > MAX_HISTORY * 2) conv.messages = conv.messages.slice(-MAX_HISTORY * 2);
    await conv.save();
    res.write('data: [DONE]\n\n');
    res.end();
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ error: e.message });
    else res.write(`data: ${JSON.stringify({ error: e.message })}\n\n`);
  }
});

router.get('/history', async (req, res) => {
  try {
    const conv = await Conversation.findOne({ userId: req.user._id }).sort({ updatedAt: -1 });
    res.json({ messages: conv?.messages ?? [] });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;

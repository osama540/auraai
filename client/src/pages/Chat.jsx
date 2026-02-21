import { useState, useRef, useEffect } from 'react';
import { streamChat, getChatHistory } from '../api';

const ACTION_OPEN_PATTERN = /\[AURA_ACTION:open:([^\]]+)\]/g;
const ACTION_SEARCH_PATTERN = /\[AURA_ACTION:search:([^\]]+)\]/g;

function stripActions(text) {
  return text
    .replace(ACTION_OPEN_PATTERN, '')
    .replace(ACTION_SEARCH_PATTERN, '')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function runActions(text) {
  const openMatch = /\[AURA_ACTION:open:([^\]]+)\]/.exec(text);
  if (openMatch) {
    let url = openMatch[1].trim();
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    window.open(url, '_blank', 'noopener');
  }
  const searchMatch = /\[AURA_ACTION:search:([^\]]+)\]/.exec(text);
  if (searchMatch) {
    openGoogleSearch(searchMatch[1].trim());
  }
}

/** Detect if user asked to search and extract query; open Google search immediately. */
function openGoogleSearch(query) {
  if (!query || !query.trim()) return;
  const url = 'https://www.google.com/search?q=' + encodeURIComponent(query.trim());
  window.open(url, '_blank', 'noopener');
}

/** If message is a search request, return the search query; else null. */
function getSearchQuery(message) {
  const m = (message || '').trim().toLowerCase();
  const patterns = [
    /^(?:search|search\s+for|search\s+on\s+(?:chrome|browser|google)\s+for?)\s+(.+)$/i,
    /^(?:google|find|look\s+up|lookup)\s+(.+)$/i,
  ];
  for (const p of patterns) {
    const match = (message || '').trim().match(p);
    if (match && match[1]) return match[1].trim();
  }
  if (m.startsWith('search ') || m.startsWith('search for ')) {
    const rest = (message || '').trim().slice(m.indexOf(' ') + 1).trim();
    if (rest) return rest;
  }
  return null;
}

export default function Chat({ user }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const messagesEndRef = useRef(null);
  const recognitionRef = useRef(null);
  const synthRef = useRef(null);
  const actionsFiredRef = useRef(false);
  const listeningTranscriptRef = useRef('');
  const [liveTranscript, setLiveTranscript] = useState('');

  useEffect(() => {
    getChatHistory().then((data) => setMessages(data.messages || [])).catch(() => {});
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const speak = (text) => {
    const toSpeak = stripActions(text);
    if (!toSpeak.trim()) return;
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(toSpeak);
    const voices = window.speechSynthesis.getVoices();
    if (voices.length) u.voice = voices[0];
    u.rate = user?.voiceProfile?.speed ?? 1;
    u.pitch = user?.voiceProfile?.pitch ?? 1;
    u.onstart = () => setSpeaking(true);
    u.onend = () => setSpeaking(false);
    window.speechSynthesis.speak(u);
    synthRef.current = u;
  };

  const startListening = () => {
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
      alert('Speech recognition not supported in this browser. Use Chrome or Edge.');
      return;
    }
    if (loading) return;
    listeningTranscriptRef.current = '';
    setLiveTranscript('');
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SpeechRecognition();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    rec.onresult = (e) => {
      const last = e.results[e.results.length - 1];
      // If we have a final phrase, send it immediately as a command/message
      if (last && last.isFinal && last[0]) {
        const finalText = last[0].transcript.trim();
        if (finalText) {
          listeningTranscriptRef.current = finalText;
          setLiveTranscript(finalText);
          sendMessage(finalText);
          listeningTranscriptRef.current = '';
          setLiveTranscript('');
        }
        return;
      }
      // Otherwise show the latest interim text while we keep listening
      if (last && !last.isFinal && last[0]) {
        setLiveTranscript(last[0].transcript);
      }
    };
    rec.onend = () => {
      if (!recognitionRef.current) setListening(false);
    };
    rec.onerror = (err) => {
      if (err.error !== 'aborted') setListening(false);
    };
    rec.start();
    setListening(true);
    recognitionRef.current = rec;
  };

  const stopListening = () => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) rec.stop();
    setListening(false);
    setLiveTranscript('');
    listeningTranscriptRef.current = '';
  };

  const sendMessage = async (text) => {
    const trimmed = (text ?? input).toString().trim();
    if (!trimmed || loading) return;
    setInput('');
    // Open search immediately when user asks to search (so it works even if AI is slow or doesn't tag)
    const searchQuery = getSearchQuery(trimmed);
    if (searchQuery) openGoogleSearch(searchQuery);
    setMessages((prev) => [...prev, { role: 'user', content: trimmed }]);
    setLoading(true);
    actionsFiredRef.current = false;
    let assistantContent = '';
    setMessages((prev) => [...prev, { role: 'assistant', content: '', streaming: true }]);
    try {
      await streamChat(trimmed, (chunk) => {
        assistantContent += chunk;
        if (!actionsFiredRef.current && (/\[AURA_ACTION:open:[^\]]+\]/.test(assistantContent) || /\[AURA_ACTION:search:[^\]]+\]/.test(assistantContent))) {
          runActions(assistantContent);
          actionsFiredRef.current = true;
        }
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last?.role === 'assistant' && last.streaming) {
            const display = stripActions(assistantContent);
            next[next.length - 1] = { ...last, content: display };
          }
          return next;
        });
      });
      setMessages((prev) => {
        const next = [...prev];
        const last = next[next.length - 1];
        if (last?.role === 'assistant') next[next.length - 1] = { ...last, streaming: false };
        return next;
      });
      speak(assistantContent);
    } catch (err) {
      setMessages((prev) => {
        const next = [...prev];
        if (next[next.length - 1]?.role === 'assistant' && next[next.length - 1].streaming) next.pop();
        return [...next, { role: 'assistant', content: `Error: ${err.message}` }];
      });
    } finally {
      setLoading(false);
    }
  };

  const assistantName = user?.assistantName || 'AURA';
  const speechSupported = typeof window !== 'undefined' && ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', maxWidth: 800, margin: '0 auto', width: '100%', padding: '1rem' }}>
      <div style={{
        flex: 1,
        overflow: 'auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '1rem',
        marginBottom: '1rem',
      }}>
        {messages.length === 0 && (
          <div style={{ textAlign: 'center', color: 'var(--aura-muted)', padding: '2rem' }}>
            <p style={{ fontSize: '1.1rem', marginBottom: '0.5rem' }}>Hey, I'm {assistantName}.</p>
            <p style={{ marginBottom: '1.5rem' }}>Tap the mic and talk — I'll reply by voice and can open sites or search the web for you.</p>
            {speechSupported && (
              <p style={{ fontSize: '0.9rem' }}>Try: &quot;Open YouTube&quot;, &quot;Search for weather in London&quot;, or ask me anything.</p>
            )}
          </div>
        )}
        {messages.map((m, i) => (
          <div
            key={i}
            style={{
              alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
              maxWidth: '85%',
              padding: '0.75rem 1rem',
              borderRadius: 16,
              background: m.role === 'user' ? 'var(--aura-primary)' : 'var(--aura-surface)',
              border: '1px solid var(--aura-border)',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {m.role === 'assistant' && <strong style={{ color: 'var(--aura-primary)', marginRight: '0.5rem' }}>{assistantName}:</strong>}
            {m.content}
            {m.streaming && <span style={{ opacity: 0.7 }}>▌</span>}
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>

      {/* Voice-first: big mic then optional text */}
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '0.75rem',
        padding: '1rem 0',
        borderTop: '1px solid var(--aura-border)',
      }}>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', width: '100%', maxWidth: 420 }}>
          {speechSupported && (
            <button
              type="button"
              onClick={listening ? stopListening : startListening}
              style={{
                flexShrink: 0,
                width: 56,
                height: 56,
                borderRadius: '50%',
                background: listening ? '#ef4444' : 'var(--aura-primary)',
                fontSize: '1.5rem',
                boxShadow: listening ? '0 0 0 4px rgba(239,68,68,0.3)' : '0 0 0 4px rgba(108,99,255,0.2)',
              }}
              title={listening ? 'Stop listening' : 'Tap to talk'}
              disabled={loading}
            >
              🎤
            </button>
          )}
          <input
            type="text"
            placeholder={speechSupported ? 'Or type here...' : 'Type your message...'}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && sendMessage()}
            style={{ flex: 1, minWidth: 0 }}
            disabled={loading}
          />
          <button type="button" onClick={() => sendMessage()} disabled={loading || !input.trim()}>
            Send
          </button>
        </div>
        {speechSupported && (
          <span style={{ color: 'var(--aura-muted)', fontSize: '0.85rem' }}>
            {listening ? 'Listening... tap mic again to stop' : 'Tap mic to talk (tap again to stop)'}
          </span>
        )}
        {listening && liveTranscript && (
          <div style={{ width: '100%', maxWidth: 420, padding: '0.5rem 0.75rem', background: 'var(--aura-surface)', borderRadius: 10, border: '1px solid var(--aura-border)', fontSize: '0.9rem', color: 'var(--aura-muted)' }}>
            {liveTranscript}
          </div>
        )}
      </div>
      {(speaking || loading) && (
        <div style={{ textAlign: 'center', color: 'var(--aura-muted)', fontSize: '0.85rem' }}>
          {loading ? 'Thinking...' : 'Speaking...'}
        </div>
      )}
    </div>
  );
}

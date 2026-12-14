import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Send, Trash2, X } from 'lucide-react';
import type { AIPick, ChatMessage, GroundingCitation, LiveGame, PaperBet } from '../types';

interface ChatPanelProps {
  open: boolean;
  onClose: () => void;
  games: LiveGame[];
  picks: AIPick[];
  paperBets: PaperBet[];
}

const STARTER_PROMPTS = [
  'Which injury tonight impacts the lines most?',
  'Break down our #1 pick and its biggest risk',
  'Where do the Polymarket odds look sharpest tonight?',
];

export function ChatPanel({ open, onClose, games, picks, paperBets }: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, streaming]);

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || streaming) return;

    setError(null);
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };
    const assistantId = `a-${Date.now() + 1}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      citations: [],
      createdAt: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages([...nextHistory, assistantPlaceholder]);
    setInput('');
    setStreaming(true);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
          picks,
          paperBets: paperBets.slice(0, 20),
        }),
      });

      if (!response.ok || !response.body) {
        const errPayload = await response.json().catch(() => ({}));
        throw new Error(
          (errPayload as { error?: string }).error || `Request failed (${response.status})`
        );
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          let eventType = 'message';
          let dataLine = '';
          for (const line of lines) {
            if (line.startsWith('event:')) {
              eventType = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLine += line.slice(5).trim();
            }
          }
          if (!dataLine) continue;
          try {
            const payload = JSON.parse(dataLine) as {
              text?: string;
              citations?: GroundingCitation[];
              error?: string;
            };
            if (eventType === 'chunk' && payload.text) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, content: m.content + payload.text } : m
                )
              );
            } else if (eventType === 'citations' && payload.citations) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, citations: payload.citations } : m
                )
              );
            } else if (eventType === 'error' && payload.error) {
              setError(payload.error);
            }
          } catch {
            // Ignore malformed partial SSE frame
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to stream analyst response';
      setError(msg);
      setMessages((prev) => prev.filter((m) => m.id !== assistantId || m.content.length > 0));
    } finally {
      setStreaming(false);
    }
  }

  if (!open) return null;

  return (
    <aside
      id="linetaker-chat-panel"
      aria-label="Analyst Chat"
      className="fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-[#232E45] bg-[#111827] shadow-2xl sm:w-[400px] lg:static lg:z-auto lg:h-[calc(100vh-4rem)] lg:w-[390px] lg:shrink-0 lg:shadow-none"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#232E45] px-4 py-3.5">
        <div>
          <h2 className="font-display text-lg font-bold tracking-wide text-[#F3F6FC]">
            Analyst Chat
          </h2>
          <p className="text-xs text-[#8C9BB5]">
            {games.length} live game{games.length === 1 ? '' : 's'} · {picks.length} active pick
            {picks.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMessages([]);
                setError(null);
              }}
              aria-label="Clear chat history"
              className="rounded-lg p-1.5 text-[#8C9BB5] hover:bg-[#1C2538] hover:text-[#F3F6FC] transition-colors"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Analyst Chat"
            className="rounded-lg p-1.5 text-[#8C9BB5] hover:bg-[#1C2538] hover:text-[#F3F6FC] transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Message List */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {messages.length === 0 ? (
          <div className="space-y-4 pt-2">
            <p className="text-sm leading-relaxed text-[#9BA8C0]">
              Ask plain-English questions about tonight&apos;s NBA slate, injury impacts,
              Polymarket odds, or your AI picks. Replies stream live with Google Search
              grounding when needed.
            </p>
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#7B8BA6]">Suggested questions</p>
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => sendMessage(prompt)}
                  className="block w-full rounded-lg border border-[#232E45] bg-[#151C2B] px-3.5 py-2.5 text-left text-xs font-medium text-[#D7E0F0] hover:border-[#FF8A3D]/60 hover:bg-[#1A2336] transition-colors"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                  msg.role === 'user'
                    ? 'bg-[#FF8A3D] text-[#0D121C] font-medium'
                    : 'border border-[#232E45] bg-[#151C2B] text-[#E6ECF8]'
                }`}
              >
                {msg.content || (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[#9BA8C0]">
                    Analyzing live slate...
                  </span>
                )}
              </div>

              {msg.role === 'assistant' && msg.citations && msg.citations.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 px-1">
                  {msg.citations.map((cite) => (
                    <a
                      key={cite.uri}
                      href={cite.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-[#FF8A3D] hover:underline"
                    >
                      <span className="max-w-[170px] truncate">{cite.title}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          ))
        )}

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#FCA5A5]"
          >
            {error}
          </div>
        )}
      </div>

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="border-t border-[#232E45] p-3"
      >
        <div className="flex items-center gap-2">
          <label htmlFor="chat-question-input" className="sr-only">
            Ask a question about tonight&apos;s games or picks
          </label>
          <input
            id="chat-question-input"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={streaming}
            placeholder="Ask about tonight's games or picks..."
            className="flex-1 rounded-lg border border-[#28354D] bg-[#0D121C] px-3.5 py-2.5 text-sm text-[#F3F6FC] placeholder-[#6B7A96] focus:border-[#FF8A3D] focus:outline-none disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={streaming || !input.trim()}
            aria-label="Send message"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#FF8A3D] text-[#0D121C] hover:bg-[#FF9C59] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </form>
    </aside>
  );
}

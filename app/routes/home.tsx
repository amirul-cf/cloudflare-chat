import type { Route } from "./+types/home";
import { useState, useEffect, useRef } from "react";
import ReactMarkdown from 'react-markdown';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

interface MessagesData {
  [conversationId: string]: Message[];
}

const STORAGE_KEYS = {
  CONVERSATIONS: 'chat-conversations',
  MESSAGES: 'chat-messages'
};

// Helper functions for localStorage
const loadFromStorage = <T,>(key: string, defaultValue: T): T => {
  if (typeof window === 'undefined') return defaultValue;
  try {
    const item = localStorage.getItem(key);
    return item ? JSON.parse(item) : defaultValue;
  } catch (error) {
    console.error(`Error loading ${key} from localStorage:`, error);
    return defaultValue;
  }
};

const saveToStorage = <T,>(key: string, data: T): void => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (error) {
    console.error(`Error saving ${key} to localStorage:`, error);
  }
};

// Fun loading messages
const LOADING_MESSAGES = [
  "Thinking... 🤔",
  "Cooking up a response... 🍳",
  "Searching my brain... 🧠",
  "Connecting the dots... 🔗",
  "Generating wisdom... ✨",
  "Consulting the AI gods... 🙏",
  "Brewing some thoughts... ☕",
  "Crunching the numbers... 📊",
  "Warming up my circuits... 🤖",
  "Finding the right words... 📝"
];

const generateId = (): string => {
  return Date.now().toString(36) + Math.random().toString(36).substr(2);
};

const generateTitle = (message: string): string => {
  const words = message.split(' ').slice(0, 6);
  return words.join(' ') + (message.split(' ').length > 6 ? '...' : '');
};

const formatTimestamp = (): string => {
  return new Date().toLocaleTimeString('en-US', { 
    hour: 'numeric', 
    minute: '2-digit',
    hour12: true 
  });
};

export function meta({}: Route.MetaArgs) {
  return [
    { title: "CloudflareChat" },
    { name: "description", content: "Professional AI Chat Interface" },
  ];
}

export function loader({ context }: Route.LoaderArgs) {
  return { message: context.cloudflare.env.VALUE_FROM_CLOUDFLARE };
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messagesData, setMessagesData] = useState<MessagesData>({});
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [inputMessage, setInputMessage] = useState('');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [loadingMessageId, setLoadingMessageId] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Load from localStorage after mount
  useEffect(() => {
    setConversations(loadFromStorage(STORAGE_KEYS.CONVERSATIONS, []));
    setMessagesData(loadFromStorage(STORAGE_KEYS.MESSAGES, {}));
  }, []);

  const currentMessages = activeConversationId ? messagesData[activeConversationId] || [] : [];

  // Save to localStorage whenever data changes
  useEffect(() => {
    saveToStorage(STORAGE_KEYS.CONVERSATIONS, conversations);
  }, [conversations]);

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.MESSAGES, messagesData);
  }, [messagesData]);

  // Auto-resize textarea
  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = 'auto';
      textarea.style.height = Math.min(textarea.scrollHeight, 200) + 'px';
    }
  }, [inputMessage]);

  const createNewConversation = (): string => {
    const newConversation: Conversation = {
      id: generateId(),
      title: 'New Chat',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    setConversations(prev => [newConversation, ...prev]);
    setActiveConversationId(newConversation.id);
    setIsSidebarOpen(false);
    return newConversation.id;
  };

  const sendMessage = async () => {
    if (!inputMessage.trim()) return;

    let conversationId = activeConversationId;
    
    // Create new conversation if none exists
    if (!conversationId) {
      conversationId = createNewConversation();
    }

    const userMessage: Message = {
      id: generateId(),
      role: 'user',
      content: inputMessage.trim(),
      timestamp: formatTimestamp()
    };

    // Add user message
    setMessagesData(prev => ({
      ...prev,
      [conversationId]: [...(prev[conversationId] || []), userMessage]
    }));

    // Update conversation title if it's the first message
    setConversations(prev => prev.map(conv => 
      conv.id === conversationId && conv.title === 'New Chat'
        ? { ...conv, title: generateTitle(userMessage.content), updatedAt: new Date().toISOString() }
        : conv
    ));

    const messageContent = inputMessage.trim();
    setInputMessage('');

    // Create assistant message placeholder for streaming
    const assistantMessageId = generateId();
    const randomLoadingMessage = LOADING_MESSAGES[Math.floor(Math.random() * LOADING_MESSAGES.length)];
    const assistantMessage: Message = {
      id: assistantMessageId,
      role: 'assistant',
      content: randomLoadingMessage,
      timestamp: formatTimestamp()
    };

    setMessagesData(prev => ({
      ...prev,
      [conversationId]: [...(prev[conversationId] || []), assistantMessage]
    }));

    setLoadingMessageId(assistantMessageId);

    try {
      // Send message to AI action
      const formData = new FormData();
      formData.append('message', messageContent);
      
      const response = await fetch('/api/chat', {
        method: 'POST',
        body: formData
      });

      if (!response.ok) {
        throw new Error('Failed to get AI response');
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();

      if (!reader) {
        throw new Error('No response body');
      }

      let buffer = '';

      // Stream the response
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value);
        buffer += chunk;
        
        // Process complete lines
        const lines = buffer.split('\n');
        buffer = lines.pop() || ''; // Keep incomplete line in buffer

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const data = line.slice(6);
            if (data === '[DONE]') {
              // Update conversation timestamp when streaming is complete
              setConversations(prev => prev.map(conv => 
                conv.id === conversationId
                  ? { ...conv, updatedAt: new Date().toISOString() }
                  : conv
              ));
              return;
            }
            
            try {
              const parsed = JSON.parse(data);
              if (parsed.response) {
                setMessagesData(prev => ({
                  ...prev,
                  [conversationId]: prev[conversationId]?.map(msg => 
                    msg.id === assistantMessageId
                      ? { ...msg, content: LOADING_MESSAGES.includes(msg.content) ? parsed.response : msg.content + parsed.response }
                      : msg
                  ) || []
                }));
                setLoadingMessageId(null);
              }
            } catch (e) {
              console.error('Error parsing SSE data:', e);
              console.error('Raw data that failed to parse:', data);
            }
          }
        }
      }
      
      // Process any remaining data in buffer when stream ends
      if (buffer.trim()) {
        const lines = buffer.split('\n');
        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const data = line.slice(6);
            if (data === '[DONE]') {
              // Update conversation timestamp when streaming is complete
              setConversations(prev => prev.map(conv => 
                conv.id === conversationId
                  ? { ...conv, updatedAt: new Date().toISOString() }
                  : conv
              ));
              return;
            }
            
            try {
              const parsed = JSON.parse(data);
              if (parsed.response) {
                setMessagesData(prev => ({
                  ...prev,
                  [conversationId]: prev[conversationId]?.map(msg => 
                    msg.id === assistantMessageId
                      ? { ...msg, content: LOADING_MESSAGES.includes(msg.content) ? parsed.response : msg.content + parsed.response }
                      : msg
                  ) || []
                }));
                setLoadingMessageId(null);
              }
            } catch (e) {
              console.error('Error parsing SSE data:', e);
              console.error('Raw data that failed to parse:', data);
            }
          }
        }
      }
      
      // Always update conversation timestamp and clear loading when stream ends
      setConversations(prev => prev.map(conv => 
        conv.id === conversationId
          ? { ...conv, updatedAt: new Date().toISOString() }
          : conv
      ));
    } catch (error) {
      console.error('Error sending message:', error);
      
      // Update the assistant message with error
      setMessagesData(prev => ({
        ...prev,
        [conversationId]: prev[conversationId]?.map(msg => 
          msg.id === assistantMessageId
            ? { ...msg, content: 'Sorry, I encountered an error while generating a response. Please try again.' }
            : msg
        ) || []
      }));
    } finally {
      // Always clear loading state regardless of success or failure
      setLoadingMessageId(null);
    }
  };

  const deleteConversation = (conversationId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    
    setConversations(prev => prev.filter(conv => conv.id !== conversationId));
    setMessagesData(prev => {
      const newData = { ...prev };
      delete newData[conversationId];
      return newData;
    });

    if (activeConversationId === conversationId) {
      setActiveConversationId(null);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <div className="flex h-screen bg-black">
      {/* Mobile Sidebar Overlay */}
      {isSidebarOpen && (
        <div 
          className="md:hidden fixed inset-0 bg-black bg-opacity-50 z-40"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside className={`fixed md:relative h-full w-64 bg-zinc-950 border-r border-zinc-800 transform transition-transform duration-200 z-50 ${
        isSidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
      }`}>
        {/* New Chat Button */}
        <div className="p-4">
          <button 
            onClick={createNewConversation}
            className="w-full flex items-center gap-3 px-3 py-3 text-sm text-zinc-200 bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors border border-zinc-700 hover:border-orange-500/50"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            New chat
          </button>
        </div>

        {/* Conversation List */}
        <nav className="flex-1 px-2 space-y-1 overflow-y-auto">
          {conversations.length === 0 ? (
            <div className="px-3 py-4 text-sm text-zinc-500 text-center">
              No conversations yet
            </div>
          ) : (
            conversations.map((conv) => {
              const handleKeyPress = (e: React.KeyboardEvent) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setActiveConversationId(conv.id);
                  setIsSidebarOpen(false);
                }
              };

              return (
                <div
                  key={conv.id}
                  role="button"
                  tabIndex={0}
                  onKeyDown={handleKeyPress}
                  onClick={() => {
                    setActiveConversationId(conv.id);
                    setIsSidebarOpen(false);
                  }}
                  className={`w-full flex items-center gap-2 px-3 py-2 text-sm rounded-lg transition-colors truncate group cursor-pointer border border-transparent ${
                    activeConversationId === conv.id
                      ? 'bg-orange-500/20 text-orange-200 border-orange-500/30'
                      : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 hover:border-orange-500/20'
                  }`}
                >
                  <span className="flex-1 text-left truncate">{conv.title}</span>
                  <button
                    onClick={(e) => deleteConversation(conv.id, e)}
                    className="opacity-0 group-hover:opacity-100 p-1 hover:bg-zinc-700 rounded transition-opacity text-zinc-400 hover:text-red-400"
                  >
                    <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              );
            })
          )}
        </nav>
      </aside>

      {/* Mobile Menu Button */}
      <button 
        onClick={() => setIsSidebarOpen(true)}
        className="md:hidden fixed top-4 left-4 z-30 p-2 text-zinc-400 hover:bg-zinc-800 hover:text-orange-400 rounded-lg border border-zinc-700"
      >
        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>

      {/* Main Chat Area */}
      <main className="flex-1 flex flex-col">
        {/* Messages Area */}
        <div className="flex-1 overflow-y-auto">
          <div className="max-w-3xl mx-auto px-4 py-8">
            {currentMessages.length === 0 ? (
              <div className="text-center py-12">
                <div className="w-16 h-16 mx-auto mb-4 bg-gradient-to-r from-orange-500 to-orange-600 rounded-full flex items-center justify-center shadow-lg shadow-orange-500/25">
                  <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
                  </svg>
                </div>
                <h2 className="text-xl font-semibold text-zinc-100 mb-2">
                  Start a new conversation
                </h2>
                <p className="text-zinc-400">
                  Type a message below to begin chatting
                </p>
              </div>
            ) : (
              currentMessages.map((message) => (
                <div
                  key={message.id}
                  className={`flex gap-4 mb-8 ${
                    message.role === 'assistant' ? 'justify-start' : 'justify-end'
                  }`}
                >
                  {message.role === 'assistant' && (
                    <div className="w-8 h-8 rounded-full bg-gradient-to-r from-orange-500 to-orange-600 flex-shrink-0 flex items-center justify-center shadow-lg shadow-orange-500/25">
                      <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                      </svg>
                    </div>
                  )}
                  
                  <div className="flex-1 max-w-2xl">
                    <div className={`px-4 py-3 rounded-lg border ${
                      message.role === 'user'
                        ? 'bg-orange-500 text-white ml-auto border-orange-500 shadow-lg shadow-orange-500/25'
                        : 'bg-zinc-900 text-zinc-100 border-zinc-700'
                    }`}>
                      {message.role === 'assistant' ? (
                        <div className="prose prose-invert prose-sm max-w-none">
                          <ReactMarkdown>
                            {message.content}
                          </ReactMarkdown>
                        </div>
                      ) : (
                        <p className="text-sm leading-relaxed whitespace-pre-wrap">
                          {message.content}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-2 px-1">
                      <span className="text-xs text-zinc-500">
                        {message.timestamp}
                      </span>
                      {message.role === 'assistant' && (
                        <div className="flex items-center gap-1 ml-auto">
                          <button className="p-1 text-zinc-500 hover:text-orange-400 transition-colors">
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
                            </svg>
                          </button>
                          <button className="p-1 text-zinc-500 hover:text-orange-400 transition-colors">
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                            </svg>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {message.role === 'user' && (
                    <div className="w-8 h-8 rounded-full bg-zinc-700 flex-shrink-0 flex items-center justify-center border border-zinc-600">
                      <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                      </svg>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Input Area */}
        <div className="border-t border-zinc-800 px-4 py-4 bg-zinc-950/50 backdrop-blur-sm">
          <div className="max-w-3xl mx-auto">
            <div className="flex items-end gap-3">
              <div className="flex-1 relative">
                <textarea
                  ref={textareaRef}
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  onKeyDown={handleKeyDown}
                  className="w-full px-4 py-3 pr-12 text-zinc-100 bg-zinc-900 border border-zinc-700 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-orange-500 placeholder-zinc-500"
                  placeholder="Send a message..."
                  rows={1}
                />
                <button className="absolute right-2 bottom-2 p-1 text-zinc-500 hover:text-orange-400 transition-colors">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                  </svg>
                </button>
              </div>
              <button 
                onClick={sendMessage}
                disabled={!inputMessage.trim()}
                className="px-4 py-3 bg-orange-500 hover:bg-orange-600 disabled:bg-zinc-700 disabled:cursor-not-allowed text-white rounded-lg transition-all shadow-lg shadow-orange-500/25 hover:shadow-orange-500/40"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                </svg>
              </button>
            </div>
            <div className="mt-2 text-xs text-center text-zinc-500">
              CloudflareChat can make mistakes. Consider checking important information.
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

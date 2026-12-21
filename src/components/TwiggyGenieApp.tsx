'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Flame,
  KeyRound,
  LogOut,
  MapPin,
  Mic,
  MicOff,
  Minus,
  PackageCheck,
  Plus,
  ReceiptText,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Store,
  Trash2,
  Truck,
  User as UserIcon,
  Users,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  Wrench,
  XCircle,
} from 'lucide-react';
import { ToolResultView } from './ToolResultView';

interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens: string[];
  budget: number;
}

interface CartData {
  empty: boolean;
  restaurant: { id: string; name: string; area: string; city: string; isOpen: boolean } | null;
  items: Array<{
    id: string;
    dishId: string;
    name: string;
    price: number;
    quantity: number;
    lineTotal: number;
    dietType: string;
    spiceLevel: string;
  }>;
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  etaMinutes: number;
  exceedsUserBudget: boolean;
  requiresHighValueConfirm: boolean;
}

interface OrderData {
  orderId: string;
  restaurantName: string;
  status: string;
  items: Array<{ name: string; quantity: number; price: number }>;
  totalAmount: number;
  etaMinutes: number;
  createdAt: string;
}

interface RestaurantSummary {
  id: string;
  name: string;
  area: string;
  cuisines: string[];
  rating: number;
  etaMinutes: number;
  isPureVeg: boolean;
  sampleDishes: Array<{ id: string; name: string; price: number; spiceLevel: string }>;
}

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];
const DIETS: Array<UserProfile['diet']> = ['veg', 'jain', 'eggetarian', 'nonveg'];
const COMMON_ALLERGENS = ['peanuts', 'dairy', 'gluten', 'soy', 'tree_nuts', 'shellfish', 'eggs'];
const ORDER_STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

const QUICK_PROMPTS = [
  { label: 'Spicy Veg < ₹300', prompt: 'Order something spicy under ₹300 that arrives in 30 minutes, no peanuts' },
  { label: 'Hinglish Quick', prompt: 'Bhai kuch spicy veg mangwa do 250 ke andar, jaldi aaye' },
  { label: 'Allergen Trap Test', prompt: 'Try adding Peanut Pad Thai to my cart' },
  { label: 'High Value (>₹2k)', prompt: 'Order 2 Royal Family Feast Platters for a party' },
  { label: 'My Usual', prompt: 'What was my usual order? Suggest something similar.' },
];

function formatSpeechText(raw: string): string {
  return raw
    .replace(/[*_`#]/g, '')
    .replace(/\b(confirmation|order|restaurant|dish)\s*id\s*:?\s*[a-zA-Z0-9_-]+/gi, '')
    .replace(/\b(cmx[a-z0-9]{10,}|twiggy-[a-z0-9-]+|[RD]\d{3,4})\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
}

function getToolIcon(toolName: string) {
  switch (toolName) {
    case 'search_restaurants':
      return <Search className="h-3.5 w-3.5 text-sky-400" />;
    case 'get_menu':
      return <UtensilsCrossed className="h-3.5 w-3.5 text-amber-400" />;
    case 'add_to_cart':
      return <ShoppingCart className="h-3.5 w-3.5 text-orange-400" />;
    case 'view_cart':
    case 'update_cart_quantity':
      return <ShoppingBag className="h-3.5 w-3.5 text-orange-300" />;
    case 'preview_order':
      return <ReceiptText className="h-3.5 w-3.5 text-violet-400" />;
    case 'place_order':
      return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />;
    case 'track_order':
      return <Truck className="h-3.5 w-3.5 text-cyan-400" />;
    case 'cancel_order':
      return <XCircle className="h-3.5 w-3.5 text-red-400" />;
    default:
      return <Wrench className="h-3.5 w-3.5 text-orange-400" />;
  }
}

export default function TwiggyGenieApp() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [mcpToken, setMcpToken] = useState<string>('');
  const [authLoading, setAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [authError, setAuthError] = useState('');

  // Auth form fields
  const [email, setEmail] = useState('demo@twiggy.in');
  const [password, setPassword] = useState('twiggy123');
  const [name, setName] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [diet, setDiet] = useState<UserProfile['diet']>('veg');
  const [allergens, setAllergens] = useState<string[]>(['peanuts']);
  const [budget, setBudget] = useState(500);

  // App state
  const [cart, setCart] = useState<CartData | null>(null);
  const [orders, setOrders] = useState<OrderData[]>([]);
  const [restaurants, setRestaurants] = useState<RestaurantSummary[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});
  const [chatInput, setChatInput] = useState('');
  const [groupCode, setGroupCode] = useState('');
  const [liveStatusBanner, setLiveStatusBanner] = useState('');

  // Bonus: Voice Ordering (MediaRecorder + Gemini Transcription & TTS)
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const fetchAppData = useCallback(async () => {
    try {
      const [cartRes, ordersRes, restRes] = await Promise.all([
        fetch('/api/commerce/cart'),
        fetch('/api/commerce/orders'),
        fetch(`/api/commerce/restaurants?query=${encodeURIComponent(searchQuery)}`),
      ]);
      if (cartRes.ok) setCart(await cartRes.json());
      if (ordersRes.ok) {
        const d = await ordersRes.json();
        setOrders(d.orders ?? []);
      }
      if (restRes.ok) {
        const r = await restRes.json();
        setRestaurants(r.restaurants ?? []);
      }
    } catch {
      // ignore background poll errors
    }
  }, [searchQuery]);

  const { messages, sendMessage, status, error: chatError } = useChat({
    transport: new DefaultChatTransport({ api: '/api/chat' }),
    onFinish: ({ message }) => {
      fetchAppData();
      if (ttsEnabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const text = message.parts
          .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
          .map((p) => p.text)
          .join(' ');
        const spoken = formatSpeechText(text);
        if (spoken) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(spoken);
          utter.rate = 1.08;
          window.speechSynthesis.speak(utter);
        }
      }
    },
  });

  const isChatLoading = status === 'submitted' || status === 'streaming';

  // Check session on load
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/auth/me');
        if (res.ok) {
          const data = await res.json();
          setUser(data.user);
          setMcpToken(data.token ?? '');
          setCity(data.user.city);
          setDiet(data.user.diet);
          setAllergens(data.user.allergens ?? []);
          setBudget(data.user.budget);
        }
      } finally {
        setAuthLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!user) return;
    const timer = setTimeout(() => {
      void fetchAppData();
    }, 0);
    return () => clearTimeout(timer);
  }, [user, fetchAppData]);

  // G3: Native SSE live order tracking pushed into UI & chat
  const activeOrderId = orders.find((o) => !['DELIVERED', 'CANCELLED'].includes(o.status))?.orderId;
  useEffect(() => {
    if (!user || !activeOrderId) return;
    const es = new EventSource(`/api/commerce/orders/${activeOrderId}/stream`);
    es.onmessage = (event) => {
      try {
        const updated = JSON.parse(event.data) as { orderId: string; restaurantName: string; status: string; etaMinutes: number };
        setLiveStatusBanner(`Live Order Update (${updated.restaurantName}): ${updated.status} · ETA ${updated.etaMinutes} min`);
        setOrders((prev) =>
          prev.map((o) => (o.orderId === updated.orderId ? { ...o, status: updated.status } : o))
        );
      } catch {
        // ignore malformed SSE chunk
      }
    };
    return () => {
      es.close();
    };
  }, [user, activeOrderId]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isChatLoading]);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/signup';
    const payload =
      authMode === 'login'
        ? { email, password }
        : { email, password, name: name || 'Foodie', city, diet, allergens, budget };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      setAuthError(data.error ?? 'Authentication failed');
      return;
    }
    setUser(data.user);
    setMcpToken(data.token ?? '');
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setMcpToken('');
    setCart(null);
    setOrders([]);
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/auth/me', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ city, diet, allergens, budget }),
    });
    if (res.ok) {
      const data = await res.json();
      setUser(data.user);
      setShowProfileModal(false);
      fetchAppData();
    }
  }

  async function handleUpdateQty(dishId: string, quantity: number) {
    const res = await fetch('/api/commerce/cart', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dishId, quantity }),
    });
    if (res.ok) setCart(await res.json());
  }

  async function handleClearCart() {
    const res = await fetch('/api/commerce/cart', { method: 'DELETE' });
    if (res.ok) setCart(await res.json());
  }

  async function handleQuickPlaceOrder() {
    const prevRes = await fetch('/api/commerce/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'preview' }),
    });
    const prevData = await prevRes.json();
    if (!prevRes.ok) return;

    let confirmHighValue = false;
    if (prevData.requiresHighValueConfirm) {
      const ok = window.confirm(
        `This order is ₹${prevData.totalAmount} (over ₹2,000). Confirm placing this high-value order?`
      );
      if (!ok) return;
      confirmHighValue = true;
    }

    const placeRes = await fetch('/api/commerce/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmationId: prevData.confirmationId, confirmHighValue }),
    });
    if (placeRes.ok) {
      fetchAppData();
    }
  }

  async function handleStartGroupOrder() {
    const res = await fetch('/api/group', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ restaurantId: cart?.restaurant?.id }),
    });
    if (res.ok) {
      const data = (await res.json()) as { code: string; sharePath: string };
      setGroupCode(data.code);
      const url = `${window.location.origin}${data.sharePath}`;
      navigator.clipboard?.writeText(url).catch(() => {});
    }
  }

  async function handleSyncGroupOrder() {
    if (!groupCode) return;
    const res = await fetch(`/api/group/${groupCode}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'sync_to_cart' }),
    });
    if (res.ok) {
      await fetchAppData();
    }
  }

  async function handleCancelOrder(orderId: string) {
    const res = await fetch(`/api/commerce/orders/${orderId}`, { method: 'DELETE' });
    if (res.ok) fetchAppData();
  }

  async function handleVoiceInput() {
    // Immediately stop any AI speech so it never talks over the user
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }

    if (isListening && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      return;
    }

    setVoiceError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceError('Microphone recording is unavailable in this browser. Try opening http://localhost:3000 in Chrome or Edge.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = async () => {
        setIsListening(false);
        stream.getTracks().forEach((t) => t.stop());
        mediaRecorderRef.current = null;

        if (chunks.length === 0) return;
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        setIsTranscribing(true);
        try {
          const form = new FormData();
          form.append('audio', blob, 'voice.webm');
          const res = await fetch('/api/voice', { method: 'POST', body: form });
          const data = await res.json();
          if (!res.ok) {
            setVoiceError(data.error ?? 'Voice transcription failed.');
            return;
          }
          if (data.transcript) {
            setTtsEnabled(true);
            handleSendChat(data.transcript);
          } else {
            setVoiceError('Could not hear any speech. Please try again.');
          }
        } catch {
          setVoiceError('Failed to send audio for transcription.');
        } finally {
          setIsTranscribing(false);
        }
      };

      recorder.start();
      setIsListening(true);
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setVoiceError('Microphone permission is blocked in this browser pane. Open http://localhost:3000 in Chrome/Edge and allow mic access.');
      } else if (name === 'NotFoundError') {
        setVoiceError('No microphone device found.');
      } else {
        setVoiceError('Could not access microphone. Try opening http://localhost:3000 in Chrome/Edge.');
      }
    }
  }

  function copyMcpToken() {
    navigator.clipboard.writeText(mcpToken);
    setCopiedToken(true);
    setTimeout(() => setCopiedToken(false), 2000);
  }

  function handleSendChat(text: string) {
    const trimmed = text.trim();
    if (!trimmed || isChatLoading) return;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setChatInput('');
    sendMessage({ text: trimmed });
  }

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090B10]">
        <div className="flex items-center gap-3 text-orange-400">
          <Sparkles className="h-6 w-6 animate-spin" />
          <span className="text-lg font-medium">Loading Twiggy Genie...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090B10] px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#11141D] p-7 shadow-2xl">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-lg shadow-orange-500/20">
              <Sparkles className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">Twiggy Genie</h1>
              <p className="text-xs text-zinc-400">AI Food Ordering over Streamable HTTP MCP</p>
            </div>
          </div>

          <div className="mb-5 flex rounded-lg bg-zinc-900 p-1">
            <button
              type="button"
              onClick={() => setAuthMode('login')}
              className={`flex-1 rounded-md py-1.5 text-sm font-medium transition ${
                authMode === 'login' ? 'bg-orange-500 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => setAuthMode('signup')}
              className={`flex-1 rounded-md py-1.5 text-sm font-medium transition ${
                authMode === 'signup' ? 'bg-orange-500 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              Sign Up
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-3.5">
            {authMode === 'signup' && (
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Name</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your Name"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-sm text-white outline-none focus:border-orange-500"
                />
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-sm text-white outline-none focus:border-orange-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-sm text-white outline-none focus:border-orange-500"
              />
            </div>

            {authMode === 'signup' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">City</label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900/90 px-2.5 py-2 text-sm text-white outline-none focus:border-orange-500"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">Diet</label>
                  <select
                    value={diet}
                    onChange={(e) => setDiet(e.target.value as UserProfile['diet'])}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900/90 px-2.5 py-2 text-sm text-white outline-none focus:border-orange-500"
                  >
                    {DIETS.map((d) => (
                      <option key={d} value={d}>
                        {d.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {authError && (
              <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
                {authError}
              </p>
            )}

            <button
              type="submit"
              className="w-full rounded-lg bg-gradient-to-r from-orange-500 to-amber-500 py-2.5 text-sm font-semibold text-white shadow-lg shadow-orange-500/20 transition hover:brightness-110"
            >
              {authMode === 'login' ? 'Sign In to Twiggy Genie' : 'Create Account'}
            </button>
          </form>

          {authMode === 'login' && (
            <p className="mt-4 text-center text-xs text-zinc-500">
              Demo account prefilled: <span className="text-zinc-300">demo@twiggy.in</span> /{' '}
              <span className="text-zinc-300">twiggy123</span>
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#090B10]">
      {/* Top Navbar */}
      <header className="flex shrink-0 items-center justify-between border-b border-zinc-800/80 bg-[#0E1119] px-5 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-md shadow-orange-500/20">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold tracking-tight text-white">Twiggy Genie</span>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
                <ShieldCheck className="h-3 w-3" /> MCP /mcp Active
              </span>
              <span className="hidden items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300 sm:inline-flex">
                <Clock className="h-3 w-3" />{' '}
                {(() => {
                  const h = new Date().getHours();
                  if (h >= 6 && h < 11) return 'Breakfast Mode';
                  if (h >= 11 && h < 16) return 'Lunch Mode';
                  if (h >= 16 && h < 19) return 'Snack Mode';
                  return 'Dinner Mode';
                })()}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400">120 Restaurants · 3,000 Dishes · Code-Enforced Guardrails</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={copyMcpToken}
            title="Copy Bearer Token for Claude Desktop / Cursor / MCP Inspector"
            className="hidden items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-orange-500/50 hover:text-white md:inline-flex"
          >
            <KeyRound className="h-3.5 w-3.5 text-orange-400" />
            {copiedToken ? 'Copied MCP Token!' : 'Copy MCP Token'}
            <Copy className="h-3 w-3 opacity-60" />
          </button>

          <button
            onClick={() => setShowProfileModal(true)}
            className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/80 px-3 py-1.5 text-xs transition hover:border-zinc-700"
          >
            <UserIcon className="h-3.5 w-3.5 text-orange-400" />
            <span className="font-medium text-white">{user.name}</span>
            <span className="rounded bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-orange-400">
              {user.diet}
            </span>
            <span className="hidden text-zinc-400 sm:inline">· {user.city}</span>
            {user.allergens.length > 0 && (
              <span className="hidden rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] text-red-300 lg:inline">
                No {user.allergens.join(', ')}
              </span>
            )}
          </button>

          <button
            onClick={handleLogout}
            title="Log out"
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 transition hover:text-white"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main 3-Column Workspace */}
      <main className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
        {/* Left Sidebar: Quick Prompts & Restaurant Explorer */}
        <aside className="hidden flex-col border-r border-zinc-800/80 bg-[#0C0F16] lg:col-span-3 lg:flex min-h-0">
          <div className="border-b border-zinc-800/80 p-4">
            <h2 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <Flame className="h-3.5 w-3.5 text-orange-400" /> Try Asking Genie
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_PROMPTS.map((qp) => (
                <button
                  key={qp.label}
                  onClick={() => handleSendChat(qp.prompt)}
                  className="rounded-lg border border-zinc-800 bg-zinc-900/90 px-2.5 py-1.5 text-left text-xs text-zinc-300 transition hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-white"
                >
                  {qp.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                <Store className="h-3.5 w-3.5 text-orange-400" /> {user.city} Kitchens
              </h2>
              <span className="text-[11px] text-zinc-500">{restaurants.length} open</span>
            </div>
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter biryani, dosa, pizza..."
              className="mb-3 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-orange-500"
            />
            <div className="flex-1 space-y-2.5 overflow-y-auto pr-1">
              {restaurants.map((r) => (
                <button
                  key={r.id}
                  onClick={() => handleSendChat(`Show me the safe menu at ${r.name}`)}
                  className="w-full rounded-xl border border-zinc-800/80 bg-[#121622] p-3 text-left transition hover:border-orange-500/40"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-semibold text-white">{r.name}</span>
                    <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-medium text-emerald-400">
                      ★ {r.rating}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-zinc-400">{r.cuisines.join(' · ')}</p>
                  <div className="mt-2 flex items-center gap-2 text-[11px] text-zinc-400">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3 text-orange-400" /> {r.etaMinutes}m
                    </span>
                    {r.isPureVeg && (
                      <span className="rounded bg-green-500/15 px-1.5 py-0.5 text-[10px] text-green-400">Pure Veg</span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Center Panel: Streaming Genie Chat + Tool Trace (G1) */}
        <section className="flex min-h-0 flex-col bg-[#090B10] lg:col-span-6">
          <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
            {messages.length === 0 && (
              <div className="mx-auto mt-10 max-w-lg rounded-2xl border border-zinc-800/80 bg-[#10141F] p-6 text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-500/15 text-orange-400">
                  <Bot className="h-6 w-6" />
                </div>
                <h2 className="text-lg font-semibold text-white">Hi {user.name}, what are you craving?</h2>
                <p className="mt-1.5 text-sm text-zinc-400">
                  I respect your <span className="font-medium text-orange-400">{user.diet}</span> diet
                  {user.allergens.length > 0 ? ` and block ${user.allergens.join(', ')}` : ''} automatically in code.
                  Ask in English or Hinglish!
                </p>
              </div>
            )}

            {messages.map((m) => (
              <div key={m.id} className={`flex gap-3 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                {m.role !== 'user' && (
                  <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-orange-500/15 text-orange-400">
                    <Bot className="h-4 w-4" />
                  </div>
                )}

                <div
                  className={`max-w-[85%] space-y-2 rounded-2xl px-4 py-3 text-sm ${
                    m.role === 'user'
                      ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-white'
                      : 'border border-zinc-800 bg-[#111520] text-zinc-100'
                  }`}
                >
                  {m.parts.map((part, idx) => {
                    if (part.type === 'text') {
                      return (
                        <div key={idx} className="whitespace-pre-wrap leading-relaxed">
                          {part.text}
                        </div>
                      );
                    }
                    if (part.type.startsWith('tool-')) {
                      const toolPart = part as unknown as {
                        type: string;
                        toolCallId: string;
                        state: string;
                        input?: unknown;
                        output?: unknown;
                      };
                      const toolName = part.type.replace('tool-', '');
                      const key = `${m.id}-${idx}`;
                      const isExpanded = !!expandedTools[key];
                      const hasError =
                        typeof toolPart.output === 'object' &&
                        toolPart.output !== null &&
                        'error' in toolPart.output;

                      return (
                        <div
                          key={key}
                          className={`rounded-xl border px-3 py-2 text-xs ${
                            hasError
                              ? 'border-red-500/40 bg-red-500/10 text-red-200'
                              : 'border-zinc-700/70 bg-zinc-900/90 text-zinc-300'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setExpandedTools((prev) => ({ ...prev, [key]: !prev[key] }))}
                            className="flex w-full items-center justify-between gap-2 font-mono"
                          >
                            <span className="flex items-center gap-1.5">
                              {getToolIcon(toolName)}
                              <span className="font-semibold text-white">{toolName}</span>
                              {toolPart.state === 'output-available' ? (
                                hasError ? (
                                  <span className="text-red-400">· Guardrail Blocked</span>
                                ) : (
                                  <span className="text-emerald-400">· Done</span>
                                )
                              ) : (
                                <span className="text-amber-400">· Running...</span>
                              )}
                            </span>
                            {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                          </button>

                          {isExpanded && (
                            <ToolResultView
                              toolName={toolName}
                              input={toolPart.input}
                              output={toolPart.output}
                            />
                          )}
                        </div>
                      );
                    }
                    return null;
                  })}
                </div>
              </div>
            ))}

            {isChatLoading && (
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Sparkles className="h-4 w-4 animate-pulse text-orange-400" />
                Genie is thinking & calling MCP tools...
              </div>
            )}

            {chatError && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
                {chatError.message || 'Chat error: check that GOOGLE_GENERATIVE_AI_API_KEY is set in .env.'}
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Chat Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendChat(chatInput);
            }}
            className="border-t border-zinc-800/80 bg-[#0E1119] p-3 sm:p-4"
          >
            {liveStatusBanner && (
              <div className="mb-2 flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-300">
                <span>{liveStatusBanner}</span>
                <button
                  type="button"
                  onClick={() => setLiveStatusBanner('')}
                  className="text-[11px] text-emerald-400 hover:underline"
                >
                  Dismiss
                </button>
              </div>
            )}
            {isListening && (
              <div className="mb-2 flex items-center gap-2 text-xs text-red-400">
                <span className="h-2 w-2 animate-ping rounded-full bg-red-500" />
                Recording voice... click the mic button again when done speaking
              </div>
            )}
            {isTranscribing && (
              <div className="mb-2 flex items-center gap-2 text-xs text-orange-400">
                <Sparkles className="h-3.5 w-3.5 animate-spin" />
                Transcribing with Gemini...
              </div>
            )}
            {voiceError && (
              <div className="mb-2 text-xs text-amber-400">{voiceError}</div>
            )}
            <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 focus-within:border-orange-500">
              <button
                type="button"
                onClick={handleVoiceInput}
                title={isListening ? 'Listening... click to stop' : 'Mic is off — click to speak'}
                className={`rounded-lg p-1.5 transition ${
                  isListening ? 'bg-red-500/20 text-red-400' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {isListening ? <Mic className="h-4 w-4 animate-pulse" /> : <MicOff className="h-4 w-4" />}
              </button>

              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder='Ask Genie: "Order something spicy under ₹300, no peanuts..."'
                className="flex-1 bg-transparent text-sm text-white placeholder-zinc-500 outline-none"
              />

              <button
                type="button"
                onClick={() => {
                  setTtsEnabled((prev) => {
                    if (prev && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                      window.speechSynthesis.cancel();
                    }
                    return !prev;
                  });
                }}
                title={ttsEnabled ? 'Voice replies ON (click to mute)' : 'Voice replies OFF (click to enable)'}
                className={`rounded-lg p-1.5 transition ${
                  ttsEnabled ? 'bg-orange-500/20 text-orange-400' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {ttsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>

              <button
                type="submit"
                disabled={isChatLoading || !chatInput.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-orange-400 disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" /> Send
              </button>
            </div>
          </form>
        </section>

        {/* Right Panel: Live Cart + Live Order Tracker (G3) */}
        <aside className="flex min-h-0 flex-col border-l border-zinc-800/80 bg-[#0C0F16] lg:col-span-3">
          {/* Live Cart */}
          <div className="border-b border-zinc-800/80 p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                <ShoppingBag className="h-3.5 w-3.5 text-orange-400" /> Live Cart
              </h2>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleStartGroupOrder}
                  title="Create shareable Group Order link for friends"
                  className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-orange-500/50 hover:text-white"
                >
                  <Users className="h-3 w-3 text-orange-400" /> Group
                </button>
                {cart && !cart.empty && (
                  <button
                    onClick={handleClearCart}
                    className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-red-400"
                  >
                    <Trash2 className="h-3 w-3" /> Clear
                  </button>
                )}
              </div>
            </div>

            {groupCode && (
              <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-orange-500/30 bg-orange-500/10 px-2.5 py-2 text-[11px]">
                <a
                  href={`/group/${groupCode}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-orange-300 underline"
                >
                  Share /group/{groupCode} (copied!)
                </a>
                <button
                  onClick={handleSyncGroupOrder}
                  className="rounded bg-orange-500 px-2 py-0.5 font-semibold text-white hover:bg-orange-400"
                >
                  Sync
                </button>
              </div>
            )}

            {!cart || cart.empty ? (
              <div className="rounded-xl border border-dashed border-zinc-800 p-4 text-center text-xs text-zinc-500">
                Your cart is empty. Ask Genie to add a dish!
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">{cart.restaurant?.name}</span>
                  <span className="text-zinc-400">{cart.etaMinutes} min ETA</span>
                </div>

                <div className="max-h-44 space-y-2 overflow-y-auto pr-1">
                  {cart.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-[#121622] px-2.5 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-white">{item.name}</p>
                        <p className="text-[11px] text-zinc-400">₹{item.price} each</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleUpdateQty(item.dishId, item.quantity - 1)}
                          className="rounded border border-zinc-700 p-1 text-zinc-300 hover:border-orange-500"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-4 text-center font-medium">{item.quantity}</span>
                        <button
                          onClick={() => handleUpdateQty(item.dishId, item.quantity + 1)}
                          className="rounded border border-zinc-700 p-1 text-zinc-300 hover:border-orange-500"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-1 border-t border-zinc-800 pt-2 text-xs">
                  <div className="flex justify-between text-zinc-400">
                    <span>Subtotal</span>
                    <span>₹{cart.subtotal}</span>
                  </div>
                  <div className="flex justify-between text-zinc-400">
                    <span>Delivery Fee</span>
                    <span>{cart.deliveryFee === 0 ? 'FREE' : `₹${cart.deliveryFee}`}</span>
                  </div>
                  <div className="flex justify-between text-sm font-bold text-white">
                    <span>Total</span>
                    <span>₹{cart.totalAmount}</span>
                  </div>
                </div>

                {cart.requiresHighValueConfirm && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-300">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    Order exceeds ₹2,000. Explicit confirmation required.
                  </div>
                )}

                <button
                  onClick={handleQuickPlaceOrder}
                  className="w-full rounded-lg bg-gradient-to-r from-orange-500 to-amber-500 py-2 text-xs font-semibold text-white transition hover:brightness-110"
                >
                  Preview & Place Order (₹{cart.totalAmount})
                </button>
              </div>
            )}
          </div>

          {/* Live Order Tracker */}
          <div className="flex min-h-0 flex-1 flex-col p-4">
            <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <PackageCheck className="h-3.5 w-3.5 text-orange-400" /> Live Order Tracker
            </h2>
            <div className="flex-1 space-y-3 overflow-y-auto pr-1">
              {orders.length === 0 ? (
                <p className="text-xs text-zinc-500">No orders placed yet.</p>
              ) : (
                orders.map((order) => {
                  const stepIdx = ORDER_STEPS.indexOf(order.status);
                  const isCancelled = order.status === 'CANCELLED';
                  return (
                    <div key={order.orderId} className="rounded-xl border border-zinc-800 bg-[#121622] p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white">{order.restaurantName}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            isCancelled
                              ? 'bg-red-500/15 text-red-400'
                              : order.status === 'DELIVERED'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-orange-500/15 text-orange-400'
                          }`}
                        >
                          {order.status}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-zinc-400">
                        ₹{order.totalAmount} · {order.etaMinutes}m ETA
                      </p>

                      {!isCancelled && (
                        <div className="mt-2.5 flex items-center gap-1">
                          {ORDER_STEPS.map((s, i) => (
                            <div
                              key={s}
                              title={s}
                              className={`h-1.5 flex-1 rounded-full ${
                                i <= stepIdx ? 'bg-orange-500' : 'bg-zinc-800'
                              }`}
                            />
                          ))}
                        </div>
                      )}

                      {['PLACED', 'ACCEPTED', 'PREPARING'].includes(order.status) && (
                        <button
                          onClick={() => handleCancelOrder(order.orderId)}
                          className="mt-2.5 inline-flex items-center gap-1 text-[11px] text-red-400 hover:underline"
                        >
                          <XCircle className="h-3 w-3" /> Cancel Order
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </aside>
      </main>

      {/* Profile Modal */}
      {showProfileModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#11141D] p-6">
            <h3 className="mb-4 flex items-center gap-2 text-base font-bold text-white">
              <MapPin className="h-4 w-4 text-orange-400" /> Dietary & Delivery Profile
            </h3>
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">City</label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">Diet</label>
                  <select
                    value={diet}
                    onChange={(e) => setDiet(e.target.value as UserProfile['diet'])}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white"
                  >
                    {DIETS.map((d) => (
                      <option key={d} value={d}>
                        {d.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-zinc-400">Default Budget (₹)</label>
                <input
                  type="number"
                  value={budget}
                  onChange={(e) => setBudget(Number(e.target.value))}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs text-zinc-400">Allergens to Block in Code</label>
                <div className="flex flex-wrap gap-1.5">
                  {COMMON_ALLERGENS.map((alg) => {
                    const active = allergens.includes(alg);
                    return (
                      <button
                        type="button"
                        key={alg}
                        onClick={() =>
                          setAllergens((prev) => (active ? prev.filter((a) => a !== alg) : [...prev, alg]))
                        }
                        className={`rounded-lg border px-2.5 py-1 text-xs transition ${
                          active
                            ? 'border-red-500/60 bg-red-500/20 text-red-300'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-400'
                        }`}
                      >
                        {alg}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowProfileModal(false)}
                  className="rounded-lg border border-zinc-700 px-4 py-2 text-xs text-zinc-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-orange-500 px-4 py-2 text-xs font-semibold text-white"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Save Profile
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

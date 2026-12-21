'use client';

import React from 'react';
import { AlertTriangle, CheckCircle2, Clock, MapPin, ShieldAlert, Store } from 'lucide-react';

interface ToolResultViewProps {
  toolName: string;
  input: unknown;
  output: unknown;
}

function formatLabel(key: string): string {
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function renderInputPills(input: unknown) {
  if (!input || typeof input !== 'object') return null;
  const entries = Object.entries(input as Record<string, unknown>).filter(
    ([k, v]) => v !== undefined && v !== null && v !== '' && !k.toLowerCase().includes('id')
  );
  if (entries.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5">
      {entries.map(([k, v]) => (
        <span
          key={k}
          className="rounded-md border border-zinc-700/70 bg-zinc-800/80 px-2 py-0.5 text-[11px] text-zinc-300"
        >
          <span className="text-zinc-400">{formatLabel(k)}:</span>{' '}
          <span className="font-medium text-white">{typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)}</span>
        </span>
      ))}
    </div>
  );
}

export function ToolResultView({ toolName, input, output }: ToolResultViewProps) {
  const data = (output && typeof output === 'object' ? output : {}) as Record<string, unknown>;

  if (typeof data.error === 'string') {
    return (
      <div className="mt-2 space-y-2 border-t border-red-500/20 pt-2">
        {renderInputPills(input)}
        <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <div>
            <p className="font-semibold text-red-300">Action Blocked</p>
            <p className="mt-0.5 text-red-200/90">{data.error}</p>
          </div>
        </div>
      </div>
    );
  }

  // 1. search_restaurants
  if (toolName === 'search_restaurants' && Array.isArray(data.restaurants)) {
    const list = data.restaurants as Array<{
      name: string;
      area?: string;
      rating: number;
      etaMinutes: number;
      cuisines?: string[];
      sampleDishes?: Array<{ name: string; price: number; spiceLevel: string; dietType: string }>;
    }>;
    return (
      <div className="mt-2 space-y-2 border-t border-zinc-800 pt-2">
        {renderInputPills(input)}
        <p className="text-[11px] text-zinc-400">
          Found <span className="font-semibold text-white">{list.length}</span> open restaurants
          {data.city ? ` in ${String(data.city)}` : ''}
          {data.mealTime ? ` (${String(data.mealTime)} menu)` : ''}
        </p>
        <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
          {list.slice(0, 6).map((r, i) => (
            <div key={i} className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-semibold text-white">
                  <Store className="h-3.5 w-3.5 text-orange-400" /> {r.name}
                </span>
                <span className="text-[11px] text-emerald-400">★ {r.rating} · {r.etaMinutes} min</span>
              </div>
              {r.sampleDishes && r.sampleDishes.length > 0 && (
                <p className="mt-1 text-[11px] text-zinc-400">
                  Top picks: {r.sampleDishes.slice(0, 3).map((d) => `${d.name} (₹${d.price})`).join(', ')}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 2. get_menu
  if (toolName === 'get_menu' && Array.isArray(data.dishes)) {
    const rest = (data.restaurant ?? {}) as { name?: string; rating?: number; etaMinutes?: number };
    const dishes = data.dishes as Array<{
      name: string;
      price: number;
      dietType: string;
      spiceLevel: string;
      safeForUser: boolean;
      safetyBlockReason?: string | null;
    }>;
    return (
      <div className="mt-2 space-y-2 border-t border-zinc-800 pt-2">
        {renderInputPills(input)}
        {rest.name && (
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-white">{rest.name}</span>
            <span className="text-zinc-400">★ {rest.rating} · {rest.etaMinutes} min</span>
          </div>
        )}
        <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
          {dishes.slice(0, 10).map((d, i) => (
            <div
              key={i}
              className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-1.5 text-xs"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-white">{d.name}</p>
                <p className="text-[11px] text-zinc-400">
                  {d.dietType.toUpperCase()} · {d.spiceLevel.replace('_', ' ')}
                  {!d.safeForUser && d.safetyBlockReason ? ` · ${d.safetyBlockReason}` : ''}
                </p>
              </div>
              <span className="shrink-0 font-semibold text-orange-300">₹{d.price}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 3. Cart / Preview Order
  if (
    ['add_to_cart', 'view_cart', 'update_cart_quantity', 'preview_order'].includes(toolName) &&
    Array.isArray(data.items)
  ) {
    const rest = (data.restaurant ?? {}) as { name?: string };
    const items = data.items as Array<{ name: string; quantity: number; lineTotal?: number; price: number }>;
    return (
      <div className="mt-2 space-y-2 border-t border-zinc-800 pt-2 text-xs">
        {renderInputPills(input)}
        {data.empty ? (
          <p className="text-zinc-400">Cart is currently empty.</p>
        ) : (
          <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-white">{rest.name ?? 'Order Summary'}</span>
              {typeof data.etaMinutes === 'number' && (
                <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                  <Clock className="h-3 w-3 text-orange-400" /> {data.etaMinutes} min
                </span>
              )}
            </div>
            <div className="space-y-1 border-y border-zinc-800/80 py-1.5">
              {items.map((item, i) => (
                <div key={i} className="flex justify-between text-zinc-300">
                  <span>
                    {item.quantity}× {item.name}
                  </span>
                  <span>₹{item.lineTotal ?? item.price * item.quantity}</span>
                </div>
              ))}
            </div>
            <div className="space-y-0.5 text-[11px] text-zinc-400">
              {typeof data.subtotal === 'number' && (
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>₹{data.subtotal}</span>
                </div>
              )}
              {typeof data.deliveryFee === 'number' && (
                <div className="flex justify-between">
                  <span>Delivery Fee</span>
                  <span>{data.deliveryFee === 0 ? 'FREE' : `₹${data.deliveryFee}`}</span>
                </div>
              )}
              <div className="flex justify-between pt-0.5 text-xs font-bold text-white">
                <span>Total</span>
                <span>₹{String(data.totalAmount ?? 0)}</span>
              </div>
            </div>
            {typeof data.deliveryAddress === 'string' && (
              <p className="flex items-center gap-1 text-[11px] text-zinc-400">
                <MapPin className="h-3 w-3 text-orange-400" /> {data.deliveryAddress}
              </p>
            )}
            {typeof data.warning === 'string' && data.warning && (
              <p className="flex items-start gap-1.5 rounded bg-amber-500/10 p-1.5 text-[11px] text-amber-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {data.warning}
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  // 4. place_order / track_order / cancel_order
  if (['place_order', 'track_order', 'cancel_order'].includes(toolName)) {
    return (
      <div className="mt-2 space-y-2 border-t border-zinc-800 pt-2 text-xs">
        {renderInputPills(input)}
        <div className="space-y-1.5 rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-semibold text-white">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              {typeof data.restaurantName === 'string' ? data.restaurantName : 'Order Update'}
            </span>
            {typeof data.status === 'string' && (
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-400">
                {data.status}
              </span>
            )}
          </div>
          {typeof data.totalAmount === 'number' && (
            <p className="text-zinc-300">
              Total: <span className="font-semibold text-white">₹{data.totalAmount}</span>
              {typeof data.etaMinutes === 'number' ? ` · ETA ${data.etaMinutes} min` : ''}
            </p>
          )}
          {typeof data.deliveryAddress === 'string' && (
            <p className="flex items-center gap-1 text-[11px] text-zinc-400">
              <MapPin className="h-3 w-3 text-orange-400" /> {data.deliveryAddress}
            </p>
          )}
          {typeof data.reason === 'string' && <p className="text-[11px] text-zinc-400">Reason: {data.reason}</p>}
        </div>
      </div>
    );
  }

  // Fallback key-value summary (still human-readable, never raw JSON)
  return (
    <div className="mt-2 space-y-1.5 border-t border-zinc-800 pt-2 text-xs text-zinc-300">
      {renderInputPills(input)}
      {Object.entries(data)
        .filter(([k]) => !k.toLowerCase().includes('id'))
        .slice(0, 6)
        .map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2">
            <span className="text-zinc-400">{formatLabel(k)}</span>
            <span className="text-right text-white">{typeof v === 'object' ? 'Updated' : String(v)}</span>
          </div>
        ))}
    </div>
  );
}

'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Plus, ShieldCheck, ShoppingBag, Users } from 'lucide-react';

interface GroupData {
  code: string;
  hostName: string;
  city: string;
  diet: string;
  allergens: string[];
  items: Array<{ id: string; friendName: string; dishName: string; price: number; quantity: number }>;
  totalAmount: number;
  restaurants: Array<{
    id: string;
    name: string;
    rating: number;
    dishes: Array<{ id: string; name: string; price: number; dietType: string; spiceLevel: string }>;
  }>;
}

function GroupOrderInner() {
  const params = useParams<{ code: string }>();
  const code = params.code;
  const [group, setGroup] = useState<GroupData | null>(null);
  const [friendName, setFriendName] = useState('');
  const [error, setError] = useState('');
  const [addedMsg, setAddedMsg] = useState('');

  const loadGroup = useCallback(async () => {
    const res = await fetch(`/api/group/${code}`);
    if (res.ok) {
      setGroup(await res.json());
    } else {
      setError('Group order link not found.');
    }
  }, [code]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadGroup();
    }, 0);
    const interval = setInterval(() => void loadGroup(), 4000);
    return () => {
      clearTimeout(t);
      clearInterval(interval);
    };
  }, [loadGroup]);

  async function addDish(dishId: string, dishName: string) {
    setError('');
    setAddedMsg('');
    const res = await fetch(`/api/group/${code}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        friendName: friendName.trim() || 'Friend',
        dishId,
        quantity: 1,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? 'Could not add dish');
      return;
    }
    setAddedMsg(`Added ${dishName} to group cart!`);
    void loadGroup();
  }

  return (
    <div className="min-h-screen bg-[#090B10] px-4 py-8 text-zinc-100">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-between">
          <Link href="/" className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Twiggy Genie
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-400">
            <ShieldCheck className="h-3.5 w-3.5" /> Group Order · {code}
          </span>
        </div>

        {!group ? (
          <div className="rounded-2xl border border-zinc-800 bg-[#11141D] p-8 text-center text-sm text-zinc-400">
            {error || 'Loading group order...'}
          </div>
        ) : (
          <div className="grid gap-6 md:grid-cols-3">
            <div className="space-y-4 md:col-span-2">
              <div className="rounded-2xl border border-zinc-800 bg-[#11141D] p-5">
                <h1 className="flex items-center gap-2 text-lg font-bold text-white">
                  <Users className="h-5 w-5 text-orange-400" /> {group.hostName}&apos;s Group Order ({group.city})
                </h1>
                <p className="mt-1 text-xs text-zinc-400">
                  Guardrails active: <span className="uppercase text-orange-400">{group.diet}</span>
                  {group.allergens.length > 0 ? ` · Blocks ${group.allergens.join(', ')}` : ''}
                </p>
                <div className="mt-4">
                  <label className="mb-1 block text-xs text-zinc-400">Your Name</label>
                  <input
                    value={friendName}
                    onChange={(e) => setFriendName(e.target.value)}
                    placeholder="Enter your name (e.g. Rohan)"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white outline-none focus:border-orange-500"
                  />
                </div>
                {error && <p className="mt-3 text-xs text-red-400">{error}</p>}
                {addedMsg && <p className="mt-3 text-xs text-emerald-400">{addedMsg}</p>}
              </div>

              <div className="space-y-4">
                {group.restaurants.map((r) => (
                  <div key={r.id} className="rounded-2xl border border-zinc-800 bg-[#11141D] p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="font-semibold text-white">{r.name}</h2>
                      <span className="text-xs text-emerald-400">★ {r.rating}</span>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {r.dishes.map((d) => (
                        <div
                          key={d.id}
                          className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0 pr-2">
                            <p className="truncate font-medium text-white">{d.name}</p>
                            <p className="text-[11px] text-zinc-400">₹{d.price} · {d.dietType}</p>
                          </div>
                          <button
                            onClick={() => addDish(d.id, d.name)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-orange-500 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-orange-400"
                          >
                            <Plus className="h-3 w-3" /> Add
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-zinc-800 bg-[#11141D] p-5 h-fit">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-white">
                <ShoppingBag className="h-4 w-4 text-orange-400" /> Shared Group Cart
              </h2>
              {group.items.length === 0 ? (
                <p className="text-xs text-zinc-500">No items added yet. Pick a dish to start!</p>
              ) : (
                <div className="space-y-2.5 text-xs">
                  {group.items.map((item) => (
                    <div key={item.id} className="flex justify-between border-b border-zinc-800/70 pb-2">
                      <div>
                        <p className="font-medium text-white">
                          {item.quantity}× {item.dishName}
                        </p>
                        <p className="text-[11px] text-zinc-400">Added by {item.friendName}</p>
                      </div>
                      <span className="font-semibold text-white">₹{item.price * item.quantity}</span>
                    </div>
                  ))}
                  <div className="flex justify-between pt-1 text-sm font-bold text-white">
                    <span>Group Total</span>
                    <span>₹{group.totalAmount}</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function GroupOrderPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#090B10] text-sm text-zinc-400">
          Loading group order...
        </div>
      }
    >
      <GroupOrderInner />
    </Suspense>
  );
}

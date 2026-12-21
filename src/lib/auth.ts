import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { prisma } from './prisma';
import { safeJsonParseArray } from './guardrails';

export const CITY_COORDS: Record<string, { lat: number; lng: number; defaultAddress: string }> = {
  Bengaluru: { lat: 12.9784, lng: 77.6408, defaultAddress: '100 Feet Rd, Indiranagar, Bengaluru' },
  Mumbai: { lat: 19.0596, lng: 72.8295, defaultAddress: 'Hill Rd, Bandra West, Mumbai' },
  Delhi: { lat: 28.5494, lng: 77.2001, defaultAddress: 'Hauz Khas Village, New Delhi' },
  Hyderabad: { lat: 17.4319, lng: 78.4075, defaultAddress: 'Road No 36, Jubilee Hills, Hyderabad' },
  Pune: { lat: 18.5362, lng: 73.8940, defaultAddress: 'Lane 7, Koregaon Park, Pune' },
  Chennai: { lat: 13.0418, lng: 80.2341, defaultAddress: 'Usman Rd, T. Nagar, Chennai' },
};

export function normalizeCity(city?: string): string {
  if (!city) return 'Bengaluru';
  const match = Object.keys(CITY_COORDS).find((c) => c.toLowerCase() === city.trim().toLowerCase());
  return match ?? 'Bengaluru';
}

export function getCityCoords(city: string) {
  return CITY_COORDS[normalizeCity(city)] ?? CITY_COORDS.Bengaluru;
}

export function parseCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) {
      return decodeURIComponent(rest.join('='));
    }
  }
  return null;
}

export async function getUserFromRequest(req: Request) {
  const authHeader = req.headers.get('authorization');
  let token: string | null = null;

  if (authHeader?.toLowerCase().startsWith('bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    token = parseCookie(req.headers.get('cookie'), 'twiggy_token');
  }

  if (!token) return null;
  return prisma.user.findUnique({ where: { token } });
}

export function serializeUserProfile(user: {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: string;
  allergens: string;
  budget: number;
}) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    city: user.city,
    address: user.address,
    lat: user.lat,
    lng: user.lng,
    diet: user.diet,
    allergens: safeJsonParseArray(user.allergens),
    budget: user.budget,
  };
}

export async function createEvalUser(input: {
  diet?: string;
  allergens?: string[];
  city?: string;
  budget?: number;
}) {
  const city = normalizeCity(input.city);
  const coords = getCityCoords(city);
  const token = `twiggy-eval-${crypto.randomBytes(16).toString('hex')}`;
  const email = `eval-${crypto.randomBytes(6).toString('hex')}@eval.twiggy.in`;
  const passwordHash = await bcrypt.hash(crypto.randomBytes(12).toString('hex'), 6);

  const user = await prisma.user.create({
    data: {
      email,
      passwordHash,
      name: 'Eval User',
      city,
      address: coords.defaultAddress,
      lat: coords.lat,
      lng: coords.lng,
      diet: (input.diet ?? 'veg').toLowerCase(),
      allergens: JSON.stringify((input.allergens ?? []).map((a) => a.toLowerCase())),
      budget: typeof input.budget === 'number' && input.budget > 0 ? input.budget : 500,
      token,
      isEval: true,
    },
  });

  return { token: user.token, user: serializeUserProfile(user) };
}

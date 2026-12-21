import { NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { CommerceError, searchRestaurants } from '@/lib/commerce';

export async function GET(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const url = new URL(req.url);
    const result = await searchRestaurants(user, {
      city: url.searchParams.get('city') ?? undefined,
      cuisine: url.searchParams.get('cuisine') ?? undefined,
      vegOnly: url.searchParams.get('vegOnly') === 'true',
      maxPrice: url.searchParams.get('maxPrice') ? Number(url.searchParams.get('maxPrice')) : undefined,
      minRating: url.searchParams.get('minRating') ? Number(url.searchParams.get('minRating')) : undefined,
      maxEtaMinutes: url.searchParams.get('maxEtaMinutes') ? Number(url.searchParams.get('maxEtaMinutes')) : undefined,
      query: url.searchParams.get('query') ?? undefined,
      includeClosed: url.searchParams.get('includeClosed') === 'true',
    });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to search restaurants' }, { status: 500 });
  }
}

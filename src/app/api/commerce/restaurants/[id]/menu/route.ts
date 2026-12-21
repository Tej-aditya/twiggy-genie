import { NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { CommerceError, getMenu } from '@/lib/commerce';

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const { id } = await context.params;
    const url = new URL(req.url);
    const result = await getMenu(user, {
      restaurantId: id,
      query: url.searchParams.get('query') ?? undefined,
      spiceLevel: url.searchParams.get('spiceLevel') ?? undefined,
      maxPrice: url.searchParams.get('maxPrice') ? Number(url.searchParams.get('maxPrice')) : undefined,
      safeOnly: url.searchParams.get('safeOnly') === 'true',
    });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to fetch menu' }, { status: 500 });
  }
}

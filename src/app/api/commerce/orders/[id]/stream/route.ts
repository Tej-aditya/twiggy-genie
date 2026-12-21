import { getUserFromRequest } from '@/lib/auth';
import { trackOrder } from '@/lib/commerce';

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return new Response('Unauthorized', { status: 401 });
  }

  const { id } = await context.params;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let lastStatus = '';
      let closed = false;

      const pushUpdate = async () => {
        if (closed) return;
        try {
          const order = await trackOrder(user, { orderId: id });
          if (order.status !== lastStatus) {
            lastStatus = order.status;
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(order)}\n\n`));
          }
          if (order.status === 'DELIVERED' || order.status === 'CANCELLED') {
            closed = true;
            controller.close();
            return;
          }
        } catch {
          closed = true;
          controller.close();
        }
      };

      await pushUpdate();
      const interval = setInterval(() => {
        void pushUpdate();
      }, 3000);

      req.signal.addEventListener('abort', () => {
        closed = true;
        clearInterval(interval);
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}

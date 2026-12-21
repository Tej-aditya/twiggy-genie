import { google } from '@ai-sdk/google';
import { generateText } from 'ai';
import { NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';

export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    return NextResponse.json({ error: 'GOOGLE_GENERATIVE_AI_API_KEY not configured' }, { status: 500 });
  }

  try {
    const formData = await req.formData();
    const audioFile = formData.get('audio');
    if (!(audioFile instanceof Blob)) {
      return NextResponse.json({ error: 'Missing audio file' }, { status: 400 });
    }

    const arrayBuffer = await audioFile.arrayBuffer();
    const base64Audio = Buffer.from(arrayBuffer).toString('base64');
    const mediaType = audioFile.type || 'audio/webm';

    const { text } = await generateText({
      model: google(process.env.GEMINI_MODEL || 'gemini-2.5-flash'),
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Transcribe this food-ordering voice message accurately in English or Hinglish. Return ONLY the transcribed text with no quotes or extra commentary.',
            },
            {
              type: 'file',
              data: base64Audio,
              mediaType,
            },
          ],
        },
      ],
    });

    return NextResponse.json({ transcript: text.trim() });
  } catch (err) {
    console.error('Voice transcription error:', err);
    return NextResponse.json({ error: 'Failed to transcribe voice audio' }, { status: 500 });
  }
}

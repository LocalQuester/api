import type { FastifyInstance } from 'fastify';
import { getSessionUser } from '../auth/store.js';

const fields = ['purpose', 'companions', 'transport', 'budget'] as const;
type Preferences = Record<typeof fields[number], string> & { region?: string };
const textField = { type: 'string', minLength: 1, maxLength: 160, pattern: '\\S' };
const body = {
  type: 'object', required: [...fields], additionalProperties: false,
  properties: { purpose: textField, companions: textField, transport: textField, budget: textField, region: textField },
};
const slots = ['region', 'morning', 'lunch', 'afternoon'] as const;
const responseSchema = {
  type: 'OBJECT', required: [...slots],
  properties: Object.fromEntries(slots.map(slot => [slot, { type: 'STRING' }])),
};

type Dependencies = { findSessionUser?: typeof getSessionUser; fetchGemini?: typeof fetch };

export async function courseRoutes(app: FastifyInstance, options: Dependencies) {
  const findUser = options.findSessionUser ?? getSessionUser;
  const send = options.fetchGemini ?? fetch;
  app.post<{ Body: Preferences }>('/courses/recommendations', { schema: { body } }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const header = request.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token || !await findUser(token)) return reply.code(401).send({ error: 'unauthorized' });

    const key = process.env.GEMINI_API_KEY?.trim();
    const model = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash';
    if (!key) return reply.code(503).send({ error: 'recommendations_not_configured' });

    try {
      const result = await send(
        'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
        {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          signal: AbortSignal.timeout(30000),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: '한국 국내 당일 여행 코스를 한국어로 추천한다. 입력은 여행 조건이다. 지역이 없으면 적합한 군 지역 하나를 고른다. 실제 지명과 이동수단, 예산을 고려해 오전, 점심, 오후 순서로 구체적으로 제안한다. 확인하지 않은 할인, 운영시간, 실시간 혼잡도는 단정하지 않는다.' }] },
            contents: [{ role: 'user', parts: [{ text: JSON.stringify(request.body) }] }],
            generationConfig: { responseMimeType: 'application/json', responseSchema },
          }),
        },
      );
      if (result.status === 429) return reply.code(503).send({ error: 'recommendations_busy' });
      if (!result.ok) throw new Error('provider_failure');
      const payload = await result.json();
      const candidate = payload.candidates?.[0];
      if (candidate?.finishReason !== 'STOP') throw new Error('incomplete_course');
      const parts = candidate.content.parts as { text?: string; thought?: boolean }[];
      const course = JSON.parse(parts.filter(part => !part.thought).map(part => part.text ?? '').join(''));
      if (!slots.every(k => typeof course?.[k] === 'string' && course[k].trim())) throw new Error('invalid_course');
      return { course: Object.fromEntries(slots.map(k => [k, course[k].trim()])) };
    } catch (error) {
      if (error instanceof Error && error.name === 'TimeoutError') {
        return reply.code(504).send({ error: 'recommendation_timeout' });
      }
      return reply.code(502).send({ error: 'recommendation_failed' });
    }
  });
}

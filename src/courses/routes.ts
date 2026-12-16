import { coursePrompt } from './course-prompt.js';
import { populationRegions, isPopulationRegion, normalizePopulationRegion } from './population-regions.js';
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
const regionSlots = ['morningRegion', 'lunchRegion', 'afternoonRegion'] as const;
const responseSchema = {
  type: 'OBJECT',
  required: [...slots, ...regionSlots],
  properties: Object.fromEntries(
    [...slots, ...regionSlots].map(slot => [
      slot,
      slot === 'region' || regionSlots.some(key => key === slot)
        ? { type: 'STRING', enum: populationRegions }
        : { type: 'STRING' },
    ]),
  ),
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

    const requestedRegion = request.body.region
      ? normalizePopulationRegion(request.body.region)
      : undefined;

    if (request.body.region && !requestedRegion) {
      return reply.code(400).send({ error: 'invalid_population_region' });
    }

    const preferences = {
      ...request.body,
      ...(requestedRegion ? { region: requestedRegion } : {}),
    };

    const key = process.env.GEMINI_API_KEY?.trim();
    const model = process.env.GEMINI_MODEL?.trim() || 'gemini-3.1-flash-lite';
    if (!key) return reply.code(503).send({ error: 'recommendations_not_configured' });

    try {
      const result = await send(
        'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
        {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          signal: AbortSignal.timeout(30000),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: coursePrompt }] },
            contents: [{ role: 'user', parts: [{ text: JSON.stringify(preferences) }] }],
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
      if (!isPopulationRegion(course.region)) {
        throw new Error('invalid_population_region');
      }
      if (requestedRegion && course.region.trim() !== requestedRegion) {
        throw new Error('unexpected_course_region');
      }
      for (const slot of regionSlots) {
        const slotRegion = course[slot];

        if (
          !isPopulationRegion(slotRegion) ||
          slotRegion.trim() !== course.region.trim()
        ) {
          throw new Error('invalid_course_slot_region');
        }
      }
      return { course: Object.fromEntries(slots.map(k => [k, course[k].trim()])) };
    } catch (error) {
      if (error instanceof Error && error.name === 'TimeoutError') {
        return reply.code(504).send({ error: 'recommendation_timeout' });
      }
      return reply.code(502).send({ error: 'recommendation_failed' });
    }
  });
}

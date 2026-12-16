// The shape the model's answer must have. Anything else is refused before it is used.
import { z } from 'zod';
import { ROUTES } from '../rules/constants';

export const CONFIDENCE = ['low', 'medium', 'high'] as const;

export const RouteSuggestionSchema = z.object({
  // First, so the model writes it before the answer: which facts in the complaint point to which route. Optional, so an
  // answer without it (an older cached one, or a seeded row) still parses. Shown to no one as a decision.
  reasoning: z.string().max(1500).optional(),
  route: z.enum(ROUTES),
  citations: z.array(z.object({
    chunkId: z.string().min(1).max(120),
    quote: z.string().min(1).max(2000),
  }).strict()).max(5),
  reasons: z.array(z.string().max(500)).max(5),
  missingFacts: z.array(z.string().max(300)).max(5),
  confidence: z.enum(CONFIDENCE),
}).strict();

export type RouteSuggestion = z.infer<typeof RouteSuggestionSchema>;

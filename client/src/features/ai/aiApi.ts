import { api } from '@/app/api';
import type { AiDraft, AiGenerateInput } from '@/types';

export const aiApi = api.injectEndpoints({
  endpoints: (build) => ({
    generateEmail: build.mutation<AiDraft, AiGenerateInput>({
      query: (body) => ({ url: '/ai/generate', method: 'POST', body, timeout: 180_000 }),
    }),
  }),
});

export const { useGenerateEmailMutation } = aiApi;

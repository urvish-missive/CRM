import { api } from '@/app/api';
import type { AiWriteInput } from '@/types';

export const aiApi = api.injectEndpoints({
  endpoints: (build) => ({
    getAiStatus: build.query<{ keyConfigured: boolean; model: string }, void>({
      query: () => '/ai/status',
    }),
    writeWithAi: build.mutation<{ subject: string; body: string }, AiWriteInput>({
      query: (body) => ({ url: '/ai/write', method: 'POST', body }),
    }),
  }),
});

export const { useGetAiStatusQuery, useWriteWithAiMutation } = aiApi;

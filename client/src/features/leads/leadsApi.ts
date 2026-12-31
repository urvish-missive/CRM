import { api, cleanParams } from '@/app/api';
import type { AttentionData } from '@/types';

export const leadsApi = api.injectEndpoints({
  endpoints: (build) => ({
    getAttention: build.query<AttentionData, { ownerId?: string; endOfToday: string }>({
      query: (params) => ({ url: '/leads/attention', params: cleanParams(params) }),
      providesTags: ['Dashboard', { type: 'Contact', id: 'LIST' }, { type: 'Activity', id: 'LIST' }],
    }),
    markReplied: build.mutation<{ campaignsStopped: number }, { id: string; channel: 'EMAIL' | 'LINKEDIN' }>({
      query: ({ id, channel }) => ({ url: `/leads/${id}/replied`, method: 'POST', body: { channel } }),
      invalidatesTags: ['Contact', 'Campaign', 'Dashboard', { type: 'Activity', id: 'LIST' }],
    }),
  }),
});

export const { useGetAttentionQuery, useMarkRepliedMutation } = leadsApi;

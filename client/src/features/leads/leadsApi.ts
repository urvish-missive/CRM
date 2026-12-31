import { api, cleanParams } from '@/app/api';
import type { AttentionData, BoardColumn, LifecycleStage } from '@/types';

export interface BoardQuery {
  ownerId?: string;
  search?: string;
}

export const leadsApi = api.injectEndpoints({
  endpoints: (build) => ({
    getBoard: build.query<BoardColumn[], BoardQuery>({
      query: (params) => ({ url: '/leads/board', params: cleanParams(params) }),
      providesTags: [{ type: 'Contact', id: 'LIST' }],
    }),
    /** Move a card: the board changes at once and goes back if saving fails. */
    moveLead: build.mutation<unknown, { id: string; to: LifecycleStage; view: BoardQuery }>({
      query: ({ id, to }) => ({ url: `/contacts/${id}`, method: 'PATCH', body: { lifecycle: to } }),
      async onQueryStarted({ id, to, view }, { dispatch, queryFulfilled }) {
        const patch = dispatch(
          leadsApi.util.updateQueryData('getBoard', view, (columns) => {
            const from = columns.find((c) => c.leads.some((l) => l.id === id));
            const target = columns.find((c) => c.stage === to);
            const lead = from?.leads.find((l) => l.id === id);
            if (!from || !target || !lead) return;
            from.leads = from.leads.filter((l) => l.id !== id);
            from.count--;
            target.leads.unshift({ ...lead, lifecycle: to });
            target.count++;
          }),
        );
        await queryFulfilled.catch(() => patch.undo());
      },
      invalidatesTags: (_r, _e, { id }) => [{ type: 'Contact', id }, { type: 'Contact', id: 'LIST' }, 'Dashboard'],
    }),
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

export const { useGetBoardQuery, useMoveLeadMutation, useGetAttentionQuery, useMarkRepliedMutation } = leadsApi;

import { api } from '@/app/api';
import type { Sender, SenderInput } from '@/types';

export const sendersApi = api.injectEndpoints({
  endpoints: (build) => ({
    getSenders: build.query<Sender[], void>({
      query: () => '/senders',
      providesTags: [{ type: 'Sender', id: 'LIST' }],
    }),
    createSender: build.mutation<Sender, SenderInput>({
      query: (body) => ({ url: '/senders', method: 'POST', body }),
      invalidatesTags: [{ type: 'Sender', id: 'LIST' }],
    }),
    updateSender: build.mutation<Sender, Partial<SenderInput> & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/senders/${id}`, method: 'PATCH', body }),
      invalidatesTags: [{ type: 'Sender', id: 'LIST' }],
    }),
    verifySender: build.mutation<Sender, string>({
      query: (id) => ({ url: `/senders/${id}/verify`, method: 'POST' }),
      invalidatesTags: [{ type: 'Sender', id: 'LIST' }],
    }),
    makeDefaultSender: build.mutation<Sender, string>({
      query: (id) => ({ url: `/senders/${id}/default`, method: 'POST' }),
      invalidatesTags: [{ type: 'Sender', id: 'LIST' }],
    }),
    testSender: build.mutation<{ ok: true }, { id: string; to: string }>({
      query: ({ id, to }) => ({ url: `/senders/${id}/test`, method: 'POST', body: { to } }),
    }),
    deleteSender: build.mutation<void, string>({
      query: (id) => ({ url: `/senders/${id}`, method: 'DELETE' }),
      invalidatesTags: [{ type: 'Sender', id: 'LIST' }],
    }),
  }),
});

export const {
  useGetSendersQuery,
  useCreateSenderMutation,
  useUpdateSenderMutation,
  useVerifySenderMutation,
  useMakeDefaultSenderMutation,
  useTestSenderMutation,
  useDeleteSenderMutation,
} = sendersApi;

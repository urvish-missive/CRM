import { api } from '@/app/api';
import type { ContactList } from '@/types';

type ListInput = { name: string; description?: string | null };

export const listsApi = api.injectEndpoints({
  endpoints: (build) => ({
    getLists: build.query<ContactList[], void>({
      query: () => '/lists',
      providesTags: (result) => [
        { type: 'List', id: 'LIST' },
        ...(result?.map((l) => ({ type: 'List' as const, id: l.id })) ?? []),
      ],
    }),
    getList: build.query<ContactList, string>({
      query: (id) => `/lists/${id}`,
      providesTags: (_r, _e, id) => [{ type: 'List', id }],
    }),
    createList: build.mutation<ContactList, ListInput>({
      query: (body) => ({ url: '/lists', method: 'POST', body }),
      invalidatesTags: [{ type: 'List', id: 'LIST' }],
    }),
    updateList: build.mutation<ContactList, ListInput & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/lists/${id}`, method: 'PATCH', body }),
      invalidatesTags: (_r, _e, { id }) => [{ type: 'List', id }, { type: 'List', id: 'LIST' }],
    }),
    deleteList: build.mutation<void, string>({
      query: (id) => ({ url: `/lists/${id}`, method: 'DELETE' }),
      invalidatesTags: [{ type: 'List', id: 'LIST' }, 'Contact', 'Campaign'],
    }),
  }),
});

export const { useGetListsQuery, useGetListQuery, useCreateListMutation, useUpdateListMutation, useDeleteListMutation } =
  listsApi;

import { api, cleanParams } from '@/app/api';
import type {
  BulkContactAction,
  Contact,
  ContactDetail,
  ContactInput,
  ContactStatus,
  ImportResult,
  PageParams,
  Paginated,
  Tag,
} from '@/types';

export interface ContactQuery extends PageParams {
  status?: ContactStatus | '';
  tagId?: string;
  listId?: string;
}

const AFFECTED = ['Contact', 'Tag', 'List', 'Dashboard'] as const;

export const contactsApi = api.injectEndpoints({
  endpoints: (build) => ({
    getContacts: build.query<Paginated<Contact>, ContactQuery>({
      query: (params) => ({ url: '/contacts', params: cleanParams(params) }),
      providesTags: (result) => [
        { type: 'Contact', id: 'LIST' },
        ...(result?.data.map((c) => ({ type: 'Contact' as const, id: c.id })) ?? []),
      ],
    }),
    getContact: build.query<ContactDetail, string>({
      query: (id) => `/contacts/${id}`,
      providesTags: (_r, _e, id) => [{ type: 'Contact', id }],
    }),
    createContact: build.mutation<Contact, ContactInput>({
      query: (body) => ({ url: '/contacts', method: 'POST', body }),
      invalidatesTags: [...AFFECTED],
    }),
    updateContact: build.mutation<Contact, { id: string } & Partial<ContactInput>>({
      query: ({ id, ...body }) => ({ url: `/contacts/${id}`, method: 'PATCH', body }),
      invalidatesTags: [...AFFECTED],
    }),
    deleteContact: build.mutation<void, string>({
      query: (id) => ({ url: `/contacts/${id}`, method: 'DELETE' }),
      invalidatesTags: [...AFFECTED],
    }),
    bulkContacts: build.mutation<{ affected: number }, BulkContactAction>({
      query: (body) => ({ url: '/contacts/bulk', method: 'POST', body }),
      invalidatesTags: [...AFFECTED],
    }),
    importContacts: build.mutation<ImportResult, { file: File; listId?: string; tags?: string }>({
      query: ({ file, listId, tags }) => {
        const form = new FormData();
        form.append('file', file);
        if (listId) form.append('listId', listId);
        if (tags) form.append('tags', tags);
        return { url: '/contacts/import', method: 'POST', body: form };
      },
      invalidatesTags: [...AFFECTED],
    }),
    getTags: build.query<Tag[], void>({
      query: () => '/tags',
      providesTags: [{ type: 'Tag', id: 'LIST' }],
    }),
    createTag: build.mutation<Tag, { name: string }>({
      query: (body) => ({ url: '/tags', method: 'POST', body }),
      invalidatesTags: [{ type: 'Tag', id: 'LIST' }],
    }),
    deleteTag: build.mutation<void, string>({
      query: (id) => ({ url: `/tags/${id}`, method: 'DELETE' }),
      invalidatesTags: [{ type: 'Tag', id: 'LIST' }, { type: 'Contact' }],
    }),
  }),
});

export const {
  useGetContactsQuery,
  useGetContactQuery,
  useCreateContactMutation,
  useUpdateContactMutation,
  useDeleteContactMutation,
  useBulkContactsMutation,
  useImportContactsMutation,
  useGetTagsQuery,
  useCreateTagMutation,
  useDeleteTagMutation,
} = contactsApi;

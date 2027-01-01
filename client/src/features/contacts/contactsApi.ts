import { api, cleanParams } from '@/app/api';
import type {
  BulkContactAction,
  Contact,
  ContactInput,
  ContactOption,
  ImportResult,
  LifecycleStage,
  PageParams,
  Paginated,
  LinkedInStatus,
} from '@/types';
import type { SortDir } from '@/components/ui/SortHeader';

export interface LinkedInLookup {
  linkedinUrl: string;
  /** A contact with this profile already exists. */
  existing: { id: string; firstName: string; lastName: string | null } | null;
  /** In the CRM already, but owned by someone else. */
  taken?: boolean;
  result: {
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    phone: string | null;
    jobTitle: string | null;
    city: string | null;
    country: string | null;
    company: { name: string; domain: string | null; industry: string | null; size: string | null; city: string | null; country: string | null } | null;
    source: 'apollo' | 'link';
    note: string | null;
  } | null;
  /** The company in this CRM (id) or one to create on save (id null). */
  company?: { id: string | null; name: string } | null;
}

export type ContactSort = 'name' | 'company' | 'stage' | 'phone' | 'country' | 'added';

export interface ContactQuery extends PageParams {
  lifecycle?: LifecycleStage | '';
  ownerId?: string;
  companyId?: string;
  source?: string;
  country?: string;
  linkedin?: LinkedInStatus | 'nolink' | '';
  /** none, noreply, replied or a campaign's id */
  campaign?: string;
  /** Only people a campaign can email. */
  emailable?: 'true';
  sort?: ContactSort;
  dir?: SortDir;
}

export const contactsApi = api.injectEndpoints({
  endpoints: (build) => ({
    getContacts: build.query<Paginated<Contact>, ContactQuery>({
      query: (params) => ({ url: '/contacts', params: cleanParams(params) }),
      providesTags: (r) => [
        { type: 'Contact', id: 'LIST' },
        ...(r?.data.map((c) => ({ type: 'Contact' as const, id: c.id })) ?? []),
      ],
    }),
    getContactOptions: build.query<ContactOption[], { search?: string; companyId?: string }>({
      query: (params) => ({ url: '/contacts/options', params: cleanParams(params) }),
      providesTags: [{ type: 'Contact', id: 'LIST' }],
    }),
    getContactSources: build.query<string[], void>({
      query: () => '/contacts/sources',
      providesTags: [{ type: 'Contact', id: 'LIST' }],
    }),
    getContactCountries: build.query<string[], void>({
      query: () => '/contacts/countries',
      providesTags: [{ type: 'Contact', id: 'LIST' }, 'Company'],
    }),
    getContact: build.query<Contact, string>({
      query: (id) => `/contacts/${id}`,
      providesTags: (_r, _e, id) => [{ type: 'Contact', id }],
    }),
    createContact: build.mutation<Contact, ContactInput>({
      query: (body) => ({ url: '/contacts', method: 'POST', body }),
      invalidatesTags: [{ type: 'Contact', id: 'LIST' }, 'Company'],
    }),
    updateContact: build.mutation<Contact, Partial<ContactInput> & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/contacts/${id}`, method: 'PATCH', body }),
      invalidatesTags: (_r, _e, { id }) => [{ type: 'Contact', id }, { type: 'Contact', id: 'LIST' }, 'Company', 'Deal', 'Campaign'],
    }),
    deleteContact: build.mutation<void, string>({
      query: (id) => ({ url: `/contacts/${id}`, method: 'DELETE' }),
      invalidatesTags: [{ type: 'Contact', id: 'LIST' }, 'Company', 'Deal', 'Activity'],
    }),
    bulkContacts: build.mutation<{ affected: number; skipped: number }, BulkContactAction>({
      query: (body) => ({ url: '/contacts/bulk', method: 'POST', body }),
      invalidatesTags: ['Contact', 'Company', 'Deal', 'Activity'],
    }),
    lookupLinkedIn: build.query<LinkedInLookup, string>({
      query: (url) => ({ url: '/contacts/lookup-linkedin', params: { url } }),
      keepUnusedDataFor: 0,
    }),
    importContacts: build.mutation<ImportResult, File>({
      query: (file) => {
        const form = new FormData();
        form.append('file', file);
        return { url: '/contacts/import', method: 'POST', body: form };
      },
      invalidatesTags: ['Contact', 'Company'],
    }),
  }),
});

export const {
  useGetContactsQuery,
  useLazyGetContactsQuery,
  useGetContactOptionsQuery,
  useGetContactSourcesQuery,
  useGetContactCountriesQuery,
  useGetContactQuery,
  useCreateContactMutation,
  useUpdateContactMutation,
  useDeleteContactMutation,
  useBulkContactsMutation,
  useImportContactsMutation,
  useLazyLookupLinkedInQuery,
} = contactsApi;

import { api, cleanParams } from '@/app/api';
import type { Company, CompanyInput, Option, PageParams, Paginated } from '@/types';

export const companiesApi = api.injectEndpoints({
  endpoints: (build) => ({
    getCompanies: build.query<Paginated<Company>, PageParams & { ownerId?: string; sort?: 'name' | 'createdAt' }>({
      query: (params) => ({ url: '/companies', params: cleanParams(params) }),
      providesTags: (r) => [
        { type: 'Company', id: 'LIST' },
        ...(r?.data.map((c) => ({ type: 'Company' as const, id: c.id })) ?? []),
      ],
    }),
    getCompanyOptions: build.query<Option[], string>({
      query: (search) => ({ url: '/companies/options', params: cleanParams({ search }) }),
      providesTags: [{ type: 'Company', id: 'LIST' }],
    }),
    getCompany: build.query<Company, string>({
      query: (id) => `/companies/${id}`,
      providesTags: (_r, _e, id) => [{ type: 'Company', id }],
    }),
    createCompany: build.mutation<Company, CompanyInput>({
      query: (body) => ({ url: '/companies', method: 'POST', body }),
      invalidatesTags: [{ type: 'Company', id: 'LIST' }],
    }),
    updateCompany: build.mutation<Company, CompanyInput & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/companies/${id}`, method: 'PATCH', body }),
      invalidatesTags: (_r, _e, { id }) => [{ type: 'Company', id }, { type: 'Company', id: 'LIST' }, 'Contact', 'Deal'],
    }),
    deleteCompany: build.mutation<void, string>({
      query: (id) => ({ url: `/companies/${id}`, method: 'DELETE' }),
      invalidatesTags: [{ type: 'Company', id: 'LIST' }, 'Contact', 'Deal', 'Activity', 'Dashboard'],
    }),
  }),
});

export const {
  useGetCompaniesQuery,
  useGetCompanyOptionsQuery,
  useGetCompanyQuery,
  useCreateCompanyMutation,
  useUpdateCompanyMutation,
  useDeleteCompanyMutation,
} = companiesApi;

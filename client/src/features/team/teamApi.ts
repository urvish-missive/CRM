import { api } from '@/app/api';
import type { CreatedInvite, Invite, Member, Role } from '@/types';

export const teamApi = api.injectEndpoints({
  endpoints: (build) => ({
    getTeam: build.query<Member[], void>({
      query: () => '/team',
      providesTags: ['Team'],
    }),
    updateMember: build.mutation<Member, { id: string; role?: Role; active?: boolean }>({
      query: ({ id, ...body }) => ({ url: `/team/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Team', 'Dashboard'],
    }),
    getInvites: build.query<Invite[], void>({
      query: () => '/team/invites',
      providesTags: ['Invite'],
    }),
    createInvite: build.mutation<CreatedInvite, { email: string; role: Role }>({
      query: (body) => ({ url: '/team/invites', method: 'POST', body }),
      invalidatesTags: ['Invite'],
    }),
    revokeInvite: build.mutation<void, string>({
      query: (id) => ({ url: `/team/invites/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Invite'],
    }),
  }),
});

export const {
  useGetTeamQuery,
  useUpdateMemberMutation,
  useGetInvitesQuery,
  useCreateInviteMutation,
  useRevokeInviteMutation,
} = teamApi;

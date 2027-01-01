import { api } from '@/app/api';
import type { AuthResponse, InviteInfo, Session } from '@/types';
import { credentialsReceived, sessionRefreshed } from './authSlice';

const storeCredentials = async (
  _arg: unknown,
  { dispatch, queryFulfilled }: { dispatch: (a: unknown) => unknown; queryFulfilled: Promise<{ data: AuthResponse }> },
) => {
  const { data } = await queryFulfilled;
  dispatch(credentialsReceived(data));
};

/** What deleting the signed-in account would remove. */
export interface AccountDeletionInfo {
  /** Nobody else can sign in, so the whole workspace goes too. */
  deletesWorkspace: boolean;
  needsAnotherAdmin: boolean;
  teammates: number;
  contacts: number;
  companies: number;
  campaigns: number;
  mailboxes: number;
}

export const authApi = api.injectEndpoints({
  endpoints: (build) => ({
    login: build.mutation<AuthResponse, { email: string; password: string }>({
      query: (body) => ({ url: '/auth/login', method: 'POST', body }),
      onQueryStarted: storeCredentials,
    }),
    register: build.mutation<AuthResponse, { name: string; email: string; password: string; workspaceName: string }>({
      query: (body) => ({ url: '/auth/register', method: 'POST', body }),
      onQueryStarted: storeCredentials,
    }),
    getInvite: build.query<InviteInfo, string>({
      query: (token) => `/auth/invites/${encodeURIComponent(token)}`,
    }),
    acceptInvite: build.mutation<AuthResponse, { token: string; name: string; password: string }>({
      query: (body) => ({ url: '/auth/invites/accept', method: 'POST', body }),
      onQueryStarted: storeCredentials,
    }),
    me: build.query<Session, void>({
      query: () => '/auth/me',
      providesTags: ['Session'],
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(sessionRefreshed(data));
        } catch {
          /* 401 is handled by the base query */
        }
      },
    }),
    getAccountDeletion: build.query<AccountDeletionInfo, void>({
      query: () => '/auth/me/deletion',
      keepUnusedDataFor: 0,
    }),
    deleteAccount: build.mutation<void, { password: string; deletesWorkspace: boolean }>({
      query: (body) => ({ url: '/auth/me/delete', method: 'POST', body }),
    }),
    updateProfile: build.mutation<Session, { name?: string; email?: string; currentPassword?: string; newPassword?: string }>({
      query: (body) => ({ url: '/auth/me', method: 'PATCH', body }),
      invalidatesTags: ['Team'],
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled;
        dispatch(sessionRefreshed(data));
      },
    }),
  }),
});

export const {
  useLoginMutation,
  useRegisterMutation,
  useGetInviteQuery,
  useAcceptInviteMutation,
  useMeQuery,
  useUpdateProfileMutation,
  useGetAccountDeletionQuery,
  useDeleteAccountMutation,
} = authApi;

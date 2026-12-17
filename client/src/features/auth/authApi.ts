import { api } from '@/app/api';
import type { AuthResponse, User } from '@/types';
import { credentialsReceived, userRefreshed } from './authSlice';

export const authApi = api.injectEndpoints({
  endpoints: (build) => ({
    login: build.mutation<AuthResponse, { email: string; password: string }>({
      query: (body) => ({ url: '/auth/login', method: 'POST', body }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled;
        dispatch(credentialsReceived(data));
      },
    }),
    register: build.mutation<AuthResponse, { name: string; email: string; password: string }>({
      query: (body) => ({ url: '/auth/register', method: 'POST', body }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled;
        dispatch(credentialsReceived(data));
      },
    }),
    me: build.query<{ user: User }, void>({
      query: () => '/auth/me',
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(userRefreshed(data.user));
        } catch {
          /* 401 is handled by the base query */
        }
      },
    }),
  }),
});

export const { useLoginMutation, useRegisterMutation, useMeQuery } = authApi;

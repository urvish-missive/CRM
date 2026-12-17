import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { AuthResponse, User } from '@/types';

const STORAGE_KEY = 'email-automation.auth';

export interface AuthState {
  token: string | null;
  user: User | null;
}

function loadState(): AuthState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as AuthState;
  } catch {
    /* corrupted storage: start signed out */
  }
  return { token: null, user: null };
}

export function persistAuth(state: AuthState) {
  if (state.token) localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  else localStorage.removeItem(STORAGE_KEY);
}

const authSlice = createSlice({
  name: 'auth',
  initialState: loadState,
  reducers: {
    credentialsReceived(state, action: PayloadAction<AuthResponse>) {
      state.token = action.payload.token;
      state.user = action.payload.user;
    },
    userRefreshed(state, action: PayloadAction<User>) {
      state.user = action.payload;
    },
    loggedOut(state) {
      state.token = null;
      state.user = null;
    },
  },
  selectors: {
    selectToken: (s) => s.token,
    selectCurrentUser: (s) => s.user,
    selectIsAuthenticated: (s) => Boolean(s.token),
  },
});

export const { credentialsReceived, userRefreshed, loggedOut } = authSlice.actions;
export const { selectToken, selectCurrentUser, selectIsAuthenticated } = authSlice.selectors;
export default authSlice;

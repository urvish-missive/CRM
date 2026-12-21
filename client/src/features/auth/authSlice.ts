import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { AuthResponse, Session, User, Workspace } from '@/types';

const STORAGE_KEY = 'sales-crm.auth';

export interface AuthState {
  token: string | null;
  user: User | null;
  workspace: Workspace | null;
}

const signedOut: AuthState = { token: null, user: null, workspace: null };

function loadState(): AuthState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...signedOut, ...(JSON.parse(raw) as AuthState) };
  } catch {
    /* corrupted storage: start signed out */
  }
  return signedOut;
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
      state.workspace = action.payload.workspace;
    },
    sessionRefreshed(state, action: PayloadAction<Session>) {
      state.user = action.payload.user;
      state.workspace = action.payload.workspace;
    },
    workspaceUpdated(state, action: PayloadAction<Workspace>) {
      state.workspace = action.payload;
    },
    loggedOut() {
      return signedOut;
    },
  },
  selectors: {
    selectToken: (s) => s.token,
    selectCurrentUser: (s) => s.user,
    selectWorkspace: (s) => s.workspace,
    selectIsAuthenticated: (s) => Boolean(s.token),
  },
});

export const { credentialsReceived, sessionRefreshed, workspaceUpdated, loggedOut } = authSlice.actions;
export const { selectToken, selectCurrentUser, selectWorkspace, selectIsAuthenticated } = authSlice.selectors;
export default authSlice;

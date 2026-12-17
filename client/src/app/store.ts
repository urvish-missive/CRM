import { configureStore, createListenerMiddleware } from '@reduxjs/toolkit';
import { setupListeners } from '@reduxjs/toolkit/query';
import { api } from './api';
import authSlice, { loggedOut, persistAuth } from '@/features/auth/authSlice';
import uiSlice from '@/features/ui/uiSlice';

const listener = createListenerMiddleware();

// Drop every cached query on sign-out so the next user never sees stale data.
listener.startListening({
  actionCreator: loggedOut,
  effect: (_action, listenerApi) => {
    listenerApi.dispatch(api.util.resetApiState());
  },
});

export const store = configureStore({
  reducer: {
    [authSlice.reducerPath]: authSlice.reducer,
    [uiSlice.reducerPath]: uiSlice.reducer,
    [api.reducerPath]: api.reducer,
  },
  middleware: (getDefault) => getDefault().prepend(listener.middleware).concat(api.middleware),
  devTools: import.meta.env.DEV,
});

let lastAuth = store.getState().auth;
store.subscribe(() => {
  const auth = store.getState().auth;
  if (auth !== lastAuth) {
    lastAuth = auth;
    persistAuth(auth);
  }
});

setupListeners(store.dispatch);

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

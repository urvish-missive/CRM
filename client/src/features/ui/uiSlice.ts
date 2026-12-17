import { createSlice } from '@reduxjs/toolkit';

interface UiState {
  sidebarOpen: boolean;
}

const uiSlice = createSlice({
  name: 'ui',
  initialState: { sidebarOpen: false } as UiState,
  reducers: {
    sidebarToggled(state) {
      state.sidebarOpen = !state.sidebarOpen;
    },
    sidebarClosed(state) {
      state.sidebarOpen = false;
    },
  },
  selectors: {
    selectSidebarOpen: (s) => s.sidebarOpen,
  },
});

export const { sidebarToggled, sidebarClosed } = uiSlice.actions;
export const { selectSidebarOpen } = uiSlice.selectors;
export default uiSlice;

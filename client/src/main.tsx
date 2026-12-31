import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { BrowserRouter } from 'react-router-dom';
import { Toaster } from 'sonner';
import { store } from '@/app/store';
import App from './App';
import { ApiLoader } from '@/components/ui/ApiLoader';
import { ConfirmHost } from '@/components/ui/ConfirmDialog';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Provider store={store}>
      <BrowserRouter>
        <App />
        <ConfirmHost />
        <ApiLoader />
        <Toaster position="top-right" richColors closeButton />
      </BrowserRouter>
    </Provider>
  </StrictMode>,
);

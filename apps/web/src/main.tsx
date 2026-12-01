import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { Raiz } from './Raiz.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Raiz />
  </StrictMode>,
);

if ('serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/service-worker.js').catch((err) => console.error('Erro ao registrar Service Worker:', err));
    });
  } else {
    navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
  }
}

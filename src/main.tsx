import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/app.css';
import { App } from './App';

// Simple spin animation helper used by lucide Loader2 icons
const style = document.createElement('style');
style.textContent = `@keyframes michelin-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } } .spin { animation: michelin-spin 0.9s linear infinite; }`;
document.head.appendChild(style);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

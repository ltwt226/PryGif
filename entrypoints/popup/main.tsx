import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initializeTheme } from '../../lib/theme';
import App from './App';
import './style.css';

const root = document.getElementById('root');
if (!root) throw new Error('PryGif popup: #root element is missing');

initializeTheme();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from '@life-manager/ui';
import { watchErrors } from '@life-manager/core';
import './index.css';

watchErrors();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Simon Guimas

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/app.css';
import './styles/print.css';
import { App } from './App';
import { StudyProvider } from './state/StudyContext';
import { StudyStore } from './state/StudyStore';

const store = new StudyStore();
(window as unknown as { __timestudy?: StudyStore }).__timestudy = store;
void store.init();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StudyProvider store={store}><App /></StudyProvider>
  </StrictMode>,
);

import React from 'react';
import { createRoot } from 'react-dom/client';
import { StepTouchApp } from './ui/StepTouchApp';
import './ui/style.css';
// Early procedural step-touch previs (proxy performer). Kept for scripts/export.ts and check:preview.
createRoot(document.getElementById('root')!).render(<React.StrictMode><StepTouchApp /></React.StrictMode>);

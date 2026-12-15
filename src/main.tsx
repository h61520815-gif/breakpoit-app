import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import './index.css';

registerSW({immediate: true});

if (typeof document !== 'undefined') {
  const preventGestureZoom = (event: Event) => {
    event.preventDefault();
  };

  document.addEventListener('gesturestart', preventGestureZoom, {passive: false});
  document.addEventListener('gesturechange', preventGestureZoom, {passive: false});
  document.addEventListener('gestureend', preventGestureZoom, {passive: false});

  document.addEventListener('dragstart', (event) => {
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest('img, [data-no-drag]')
    ) {
      event.preventDefault();
    }
  });

  document.addEventListener('contextmenu', (event) => {
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest('img, [data-no-context-menu]')
    ) {
      event.preventDefault();
    }
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);

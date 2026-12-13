import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

// Register Workbox service worker in safe prompt mode (no forced reload mid-workout/GPP)
let swUpdateAvailable = false;
const swUpdateListeners = new Set<() => void>();

const updateSW = registerSW({
  onNeedRefresh() {
    swUpdateAvailable = true;
    swUpdateListeners.forEach((listener) => listener());
  },
});

const Root: React.FC = () => {
  const [swUpdateReady, setSwUpdateReady] = useState(swUpdateAvailable);

  useEffect(() => {
    if (swUpdateAvailable) {
      setSwUpdateReady(true);
    }
    const handleUpdateReady = () => setSwUpdateReady(true);
    swUpdateListeners.add(handleUpdateReady);
    return () => {
      swUpdateListeners.delete(handleUpdateReady);
    };
  }, []);

  const handleApplySwUpdate = () => {
    void updateSW(true);
  };

  return (
    <ErrorBoundary>
      <App
        swUpdateReady={swUpdateReady}
        onApplySwUpdate={handleApplySwUpdate}
      />
    </ErrorBoundary>
  );
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);


import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider } from './contexts/AuthContext';
import { MockTenantProvider } from './contexts/MockTenantContext';
import { LanguageProvider } from './contexts/LanguageContext';
import { DisplayScaleProvider } from './contexts/DisplayScaleContext';

const initApp = () => {
  const rootElement = document.getElementById('root');
  if (!rootElement) {
    console.error("Critical Failure: Mount target '#root' not found in DOM.");
    return;
  }

  const root = ReactDOM.createRoot(rootElement);
  // Removed StrictMode to prevent reconciliation errors (like removeChild) 
  // that occur in specific sandbox/origin-restricted environments.
  root.render(
    <ErrorBoundary>
      <DisplayScaleProvider>
        <LanguageProvider>
          <AuthProvider>
            <MockTenantProvider>
              <App />
            </MockTenantProvider>
          </AuthProvider>
        </LanguageProvider>
      </DisplayScaleProvider>
    </ErrorBoundary>
  );

  /**
   * Service Worker Registration (Production Only; Cleanup in Dev to prevent stale Vite chunks)
   */
  if ('serviceWorker' in navigator) {
    if (import.meta.env.DEV) {
      navigator.serviceWorker.getRegistrations().then(registrations => {
        registrations.forEach(reg => {
          reg.unregister().catch(() => {});
        });
      }).catch(() => {});
      if ('caches' in window) {
        caches.keys().then(keys => {
          keys.forEach(key => {
            caches.delete(key).catch(() => {});
          });
        }).catch(() => {});
      }
    } else {
      const host = window.location.hostname || '';
      const isLocalhost = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
      const isHttpsOrLocal = window.location.protocol === 'https:' || isLocalhost;
      const isAiStudioDevHost = host.startsWith('ais-dev-');
      const isSecure = window.isSecureContext;
      const hasValidOrigin = window.location.origin !== 'null' && !!window.location.host;

      if (isSecure && hasValidOrigin && isHttpsOrLocal && !isAiStudioDevHost) {
        window.addEventListener('load', () => {
          navigator.serviceWorker
            .register('/sw.js', { scope: '/' })
            .then(registration => {
              // Promote waiting worker automatically if a fresh build is queued
              if (registration.waiting) {
                registration.waiting.postMessage({ type: 'SKIP_WAITING' });
              }
              registration.addEventListener('updatefound', () => {
                const installing = registration.installing;
                if (!installing) return;
                installing.addEventListener('statechange', () => {
                  if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                    installing.postMessage({ type: 'SKIP_WAITING' });
                  }
                });
              });
              registration.update().catch(() => {});
              console.debug('IRSW Service Worker active. Scope:', registration.scope);
            })
            .catch((e: unknown) => {
              const errorMessage = e instanceof Error ? e.message : String(e);
              const errorName = e instanceof Error ? e.name : 'UnknownError';

              if (errorName === 'SecurityError' || errorMessage.includes('origin') || errorMessage.includes('cross-origin')) {
                console.debug('IRSW Service Worker skipped: Environment restriction or origin mismatch.');
              } else {
                console.warn('IRSW Service Worker registration failed:', errorMessage);
              }
            });
        });
      } else {
        console.debug('IRSW Service Worker bypassed: Non-eligible host or insecure context.');
      }
    }
  }
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}

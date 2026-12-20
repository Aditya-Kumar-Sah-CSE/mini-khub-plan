import React, { useEffect, useState } from 'react';
import { Download, Share, Smartphone } from 'lucide-react';
import { Modal } from '../common/Modal';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mediaMatch =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone = Boolean(
    (window.navigator as Navigator & { standalone?: boolean }).standalone
  );
  return mediaMatch || iosStandalone;
}

function detectIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

interface ClientInstallAppButtonProps {
  projectName?: string;
}

export const ClientInstallAppButton: React.FC<ClientInstallAppButtonProps> = ({
  projectName,
}) => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(detectStandalone);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setHelpOpen(false);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  if (isInstalled) return null;

  const isIos = detectIos();

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setIsInstalled(true);
      }
      setDeferredPrompt(null);
      return;
    }
    setHelpOpen(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleInstallClick}
        className="inline-flex items-center gap-1.5 px-gutter-sm sm:px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low font-label text-label-sm sm:text-label-md transition-colors shrink-0"
      >
        <Download className="w-3.5 h-3.5 text-secondary shrink-0" aria-hidden="true" />
        <span>Install App</span>
      </button>

      <Modal
        isOpen={helpOpen}
        title="Install Project App"
        subtitle={
          projectName
            ? `Add "${projectName}" to your home screen for one-tap access.`
            : 'Add this private client portal to your home screen.'
        }
        onClose={() => setHelpOpen(false)}
        footer={
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setHelpOpen(false)}
              className="px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md"
            >
              Got it
            </button>
          </div>
        }
      >
        <div className="p-gutter-lg sm:p-gutter-xl flex flex-col gap-gutter-md text-body-md text-on-surface">
          {isIos ? (
            <ol className="flex flex-col gap-gutter-sm list-decimal pl-5">
              <li>
                Tap the{' '}
                <span className="inline-flex items-center gap-1 font-medium">
                  <Share className="w-3.5 h-3.5 text-secondary inline" aria-hidden="true" />
                  Share
                </span>{' '}
                button in Safari&apos;s toolbar.
              </li>
              <li>
                Scroll down and select <strong>Add to Home Screen</strong>.
              </li>
              <li>
                Tap <strong>Add</strong> to install your project workspace as an app.
              </li>
            </ol>
          ) : (
            <ol className="flex flex-col gap-gutter-sm list-decimal pl-5">
              <li>
                Open your browser menu (<strong>⋮</strong> in Chrome/Edge on Android or the install icon in the address bar on desktop).
              </li>
              <li>
                Select <strong>Install app</strong> or <strong>Add to Home screen</strong>.
              </li>
              <li>
                <span className="inline-flex items-center gap-1">
                  <Smartphone className="w-3.5 h-3.5 text-secondary inline" aria-hidden="true" />
                  It will open directly to this project workspace whenever launched.
                </span>
              </li>
            </ol>
          )}
        </div>
      </Modal>
    </>
  );
};


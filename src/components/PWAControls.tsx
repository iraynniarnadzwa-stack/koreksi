import React, { useState } from 'react';
import {
  Download,
  RefreshCw,
  Share,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'login';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'sidebar',
}) => {
  const { isInstallable, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await promptInstall();
      if (!accepted) {
        setShowGuideModal(true);
      }
      return;
    }
    setShowGuideModal(true);
  };

  return (
    <>
      {variant === 'sidebar' ? (
        <button
          type="button"
          onClick={handleClick}
          className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          Instal di Perangkat
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-sky-800 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors"
        >
          <Smartphone className="w-4 h-4 text-sky-600 shrink-0" />
          Instal Aplikasi di HP / Laptop (Multi-Perangkat)
        </button>
      )}

      {showGuideModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-lg">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-sky-50 border border-sky-200 flex items-center justify-center text-sky-600 shrink-0">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-display font-semibold text-slate-900">
                    Instal KorektorAI di Perangkat
                  </h3>
                  <p className="text-xs text-slate-500">
                    Data ujian & nilai otomatis tersinkron antar perangkat
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1"
                aria-label="Tutup panduan instalasi"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="space-y-2.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-4 leading-relaxed">
                <div className="font-semibold text-slate-900">
                  Langkah Instal di iPhone / iPad (Safari):
                </div>
                <ol className="list-decimal list-inside space-y-1.5">
                  <li>
                    Pastikan Anda membuka alamat aplikasi ini di browser{' '}
                    <strong>Safari</strong>.
                  </li>
                  <li>
                    Ketuk ikon <Share className="w-3.5 h-3.5 inline text-sky-600" />{' '}
                    <strong>Bagikan (Share)</strong> di bilah Safari.
                  </li>
                  <li>
                    Pilih <strong>Tambah ke Layar Utama (Add to Home Screen)</strong>{' '}
                    lalu ketuk <strong>Tambah</strong>.
                  </li>
                </ol>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-4 leading-relaxed">
                <div className="font-semibold text-slate-900">
                  Langkah Instal di Android / Laptop (Chrome atau Edge):
                </div>
                <ol className="list-decimal list-inside space-y-1.5">
                  <li>
                    Buka alamat aplikasi ini pada tab browser langsung (bukan di dalam jendela pratinjau).
                  </li>
                  <li>
                    Klik ikon <strong>Instal</strong> di bilah alamat browser atau buka menu browser lalu pilih{' '}
                    <strong>Instal Aplikasi / Tambahkan ke Layar Utama</strong>.
                  </li>
                  <li>
                    Login dengan akun guru atau admin yang sama di setiap perangkat untuk sinkronisasi otomatis.
                  </li>
                </ol>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
              >
                Mengerti
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

interface OfflineIndicatorProps {
  isOnline: boolean;
  pendingSyncCount: number;
  isFlushingSync: boolean;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  isOnline,
  pendingSyncCount,
  isFlushingSync,
}) => {
  if (isOnline && pendingSyncCount === 0 && !isFlushingSync) {
    return null;
  }

  if (!isOnline) {
    return (
      <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2">
          <WifiOff className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            <strong>Koneksi terputus (Mode Offline).</strong> Perubahan nilai atau paket soal tetap disimpan sementara dan akan dikirim otomatis ke server saat perangkat online kembali.
          </span>
        </div>
        {pendingSyncCount > 0 && (
          <span className="font-semibold text-amber-800 whitespace-nowrap">
            {pendingSyncCount} antrean
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="bg-sky-50 border border-sky-200 text-sky-900 rounded-xl px-4 py-2.5 flex items-center gap-2 text-xs">
      <RefreshCw className="w-4 h-4 text-sky-600 animate-spin shrink-0" />
      <span>
        Menyinkronkan {pendingSyncCount > 0 ? `${pendingSyncCount} ` : ''}perubahan tertunda ke server agar terbaca di semua perangkat...
      </span>
    </div>
  );
};

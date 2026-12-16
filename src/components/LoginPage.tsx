import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  GraduationCap,
  LogIn,
  Loader2,
  AlertTriangle,
  Lock,
  Eye,
  EyeOff,
  KeyRound,
  User,
} from 'lucide-react';
import type { UserProfile } from '../types/exam';
import {
  claimAdminPassword,
  getAuthStatus,
  loginWithUsernamePassword,
} from '../lib/apiClient';
import { PWAInstallButton } from './PWAControls';

interface LoginPageProps {
  onLoginSuccess: (user: UserProfile) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');

  // First-run Admin setup (only shown if ADMIN_PASSCODE is unset and admin hasn't claimed a password yet)
  const [adminConfigured, setAdminConfigured] = useState(true);
  const [showAdminSetup, setShowAdminSetup] = useState(false);
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [confirmAdminPassword, setConfirmAdminPassword] = useState('');
  const [claimingAdmin, setClaimingAdmin] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getAuthStatus()
      .then((status) => {
        if (!cancelled) {
          setAdminConfigured(status.adminConfigured);
        }
      })
      .catch(() => {
        // Ignore transient status fetch failure
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setAuthError('Username dan password wajib diisi.');
      return;
    }
    setAuthError('');
    setSigningIn(true);
    try {
      const res = await loginWithUsernamePassword(username.trim(), password);
      onLoginSuccess(res.user);
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? (err as { code?: string }).code
          : undefined;
      if (code === 'ADMIN_NOT_CLAIMED') {
        setAdminConfigured(false);
        setShowAdminSetup(true);
      }
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Gagal masuk. Periksa username dan password Anda.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newAdminPassword.length < 8) {
      setAuthError('Password Admin baru minimal 8 karakter.');
      return;
    }
    if (newAdminPassword !== confirmAdminPassword) {
      setAuthError('Konfirmasi password Admin tidak cocok.');
      return;
    }
    setAuthError('');
    setClaimingAdmin(true);
    try {
      const res = await claimAdminPassword(newAdminPassword);
      onLoginSuccess(res.user);
    } catch (err: unknown) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Gagal mengaktifkan password Admin.'
      );
    } finally {
      setClaimingAdmin(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-3xl w-full grid grid-cols-1 md:grid-cols-12 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        {/* Left Brand & Role Overview */}
        <div className="md:col-span-5 bg-slate-900 text-white p-7 flex flex-col justify-between space-y-6">
          <div className="space-y-3">
            <div className="text-xs font-medium text-sky-400 tracking-wide uppercase">
              Portal Koreksi Ujian Terpadu
            </div>
            <h1 className="text-2xl font-display font-bold tracking-tight">
              KorektorAI
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Pemindai lembar jawab LJK otomatis berbasis AI untuk Pilihan Ganda, Menjodohkan, dan Essay bagi Guru Mapel serta Admin Sekolah.
            </p>
          </div>

          <div className="space-y-3.5 pt-4 border-t border-slate-800">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-slate-800 flex items-center justify-center text-sky-400 shrink-0 mt-0.5">
                <GraduationCap className="w-4 h-4" />
              </div>
              <div>
                <div className="text-sm font-semibold text-white">
                  Guru Mata Pelajaran
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Atur biodata mapel & kunci soal, scan LJK siswa, sesuaikan poin manual, dan ekspor Excel/PDF.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-slate-800 flex items-center justify-center text-emerald-400 shrink-0 mt-0.5">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <div className="text-sm font-semibold text-white">
                  Admin Sekolah
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Kelola akun guru mapel dan pantau seluruh paket ujian serta nilai siswa lintas kelas.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Right Username & Password Form */}
        <div className="md:col-span-7 p-7 flex flex-col justify-center space-y-5">
          {showAdminSetup && !adminConfigured ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="text-xl font-display font-bold text-slate-900">
                    Aktivasi Password Admin
                  </h2>
                  <p className="text-xs text-slate-500">
                    Atur password pertama kali untuk akun <strong className="text-slate-700">admin</strong> (minimal 8 karakter).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowAdminSetup(false);
                    setAuthError('');
                  }}
                  className="text-xs font-medium text-sky-700 hover:underline whitespace-nowrap"
                >
                  Kembali ke Login
                </button>
              </div>

              {authError && (
                <div className="flex items-start gap-2 p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              <form onSubmit={handleClaimAdmin} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Username Admin
                  </label>
                  <input
                    type="text"
                    readOnly
                    value="admin"
                    className="w-full px-3.5 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-lg cursor-default"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Password Admin Baru
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newAdminPassword}
                    onChange={(e) => setNewAdminPassword(e.target.value)}
                    placeholder="Minimal 8 karakter"
                    className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Konfirmasi Password Admin
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={confirmAdminPassword}
                    onChange={(e) => setConfirmAdminPassword(e.target.value)}
                    placeholder="Ulangi password baru"
                    className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
                  />
                </div>

                <button
                  type="submit"
                  disabled={claimingAdmin}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-xl transition-colors"
                >
                  {claimingAdmin ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Mengaktifkan Admin...
                    </>
                  ) : (
                    <>
                      <KeyRound className="w-4 h-4" />
                      Simpan & Masuk Sebagai Admin
                    </>
                  )}
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="space-y-1">
                <h2 className="text-xl font-display font-bold text-slate-900">
                  Masuk Akun Pengguna
                </h2>
                <p className="text-xs text-slate-500">
                  Masukkan username (nama guru / admin) dan password Anda.
                </p>
              </div>

              {authError && (
                <div className="flex items-start gap-2 p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="login-username"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Username
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-username"
                      type="text"
                      autoComplete="username"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Contoh: Siti Aminah atau admin"
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan password"
                      className="w-full pl-10 pr-10 py-2.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      aria-label={
                        showPassword
                          ? 'Sembunyikan password'
                          : 'Tampilkan password'
                      }
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={signingIn}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-xl transition-colors"
                >
                  {signingIn ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Memverifikasi...
                    </>
                  ) : (
                    <>
                      <LogIn className="w-4 h-4" />
                      Masuk
                    </>
                  )}
                </button>
              </form>

              <div className="pt-4 border-t border-slate-100 space-y-2.5 text-xs text-slate-500">
                <div className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                  <div>
                    <span className="font-medium text-slate-700">
                      Sampel Akun Guru:
                    </span>{' '}
                    username{' '}
                    <code className="font-mono text-slate-900 bg-white px-1.5 py-0.5 rounded border border-slate-200">
                      Siti Aminah
                    </code>
                  </div>
                  <button
                    type="button"
                    onClick={() => setUsername('Siti Aminah')}
                    className="text-sky-700 hover:text-sky-800 font-medium whitespace-nowrap"
                  >
                    Isi Username
                  </button>
                </div>

                {!adminConfigured && (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span>Belum mengatur password Admin?</span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAdminSetup(true);
                        setAuthError('');
                      }}
                      className="font-semibold text-slate-800 hover:text-sky-700 underline whitespace-nowrap"
                    >
                      Atur Password Admin Pertama Kali
                    </button>
                  </div>
                )}

                <div className="pt-1">
                  <PWAInstallButton variant="login" />
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

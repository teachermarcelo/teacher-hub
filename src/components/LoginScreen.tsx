import React, { useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Layers,
  Mail,
  Moon,
  PenTool,
  ShieldCheck,
  Sun,
  Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { sendAccountPasswordReset } from '../lib/firebase';

interface Props {
  darkMode: boolean;
  onToggleTheme: () => void;
}

export const LoginScreen: React.FC<Props> = ({ darkMode, onToggleTheme }) => {
  const { signInWithGoogle, signInWithEmail, authError } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resetFeedback, setResetFeedback] = useState<string | null>(null);

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetFeedback(null);
    setSubmitting(true);
    await signInWithEmail(email, password);
    setSubmitting(false);
  };

  const handleForgotPassword = async () => {
    if (!email.trim()) {
      setResetFeedback('Digite seu e-mail acima primeiro para receber o link de redefinição.');
      return;
    }
    const res = await sendAccountPasswordReset(email);
    setResetFeedback(res.message);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0E1D] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="w-full max-w-7xl mx-auto px-6 py-5 flex items-center justify-between gap-8">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 flex items-center justify-center text-white shadow-lg shadow-violet-600/25">
            <GraduationCap className="w-5 h-5" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight">
            Teacher Hub <span className="text-violet-500">Pro</span>
          </span>
        </div>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
          <a href="#ambientes" className="hover:text-violet-600 dark:hover:text-violet-400 transition-colors whitespace-nowrap">
            Ambientes
          </a>
          <a href="#recursos" className="hover:text-violet-600 dark:hover:text-violet-400 transition-colors whitespace-nowrap">
            Recursos Pedagógicos
          </a>
          <a href="#seguranca" className="hover:text-violet-600 dark:hover:text-violet-400 transition-colors whitespace-nowrap">
            Segurança & LGPD
          </a>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={onToggleTheme}
            className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141930] text-slate-600 dark:text-slate-300 hover:border-violet-500/50 transition-colors"
            aria-label="Alternar tema"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            onClick={signInWithGoogle}
            className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            Entrar com Google
          </button>
        </div>
      </header>

      {/* Main Split Hero */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-6 py-8 lg:py-12 grid lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-6 space-y-6">
          <p className="text-sm font-semibold text-violet-600 dark:text-violet-400">
            Plataforma SaaS Educacional · Gestão Completa de Ensino
          </p>
          <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.1] text-slate-900 dark:text-white">
            Seu centro de ensino, gestão e aprendizado em um só lugar.
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-300 max-w-xl leading-relaxed">
            Gerencie alunos, turmas CEFR, aulas semanais fixas e programadas, central de materiais com pastas e links
            múltiplos, correção com anotações visuais e portal exclusivo do aluno.
          </p>

          <div id="ambientes" className="space-y-3 pt-1">
            <div className="p-3.5 rounded-xl bg-white dark:bg-[#141930] border border-slate-200 dark:border-slate-800 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-violet-600/15 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
                <Layers className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Teacher Dashboard</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Turmas CEFR, aulas recorrentes, materiais, pastas, links múltiplos, correções e financeiro.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-white dark:bg-[#141930] border border-slate-200 dark:border-slate-800 flex items-center gap-3" id="recursos">
              <div className="w-9 h-9 rounded-lg bg-blue-600/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <BookOpen className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Student Dashboard</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Acesso individual com e-mail e senha (ou Google) para aulas, materiais, tarefas e notas.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-white dark:bg-[#141930] border border-slate-200 dark:border-slate-800 flex items-center gap-3" id="seguranca">
              <div className="w-9 h-9 rounded-lg bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Users className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Admin Dashboard</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Gestão global de usuários, criação de aulas, planos, armazenamento e auditoria imutável.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Right Sign-in Card (Email + Password + Google) */}
        <div className="lg:col-span-6 lg:pl-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141930] p-6 sm:p-8 shadow-2xl space-y-5 max-w-lg mx-auto">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  Acessar Plataforma
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Entre com e-mail e senha cadastrados ou com sua conta Google.
                </p>
              </div>
              <ShieldCheck className="w-6 h-6 text-violet-500 shrink-0" />
            </div>

            {/* Email & Password Form */}
            <form onSubmit={handleEmailSubmit} className="space-y-3.5">
              <div>
                <label className="text-xs font-semibold block mb-1 text-slate-700 dark:text-slate-300">
                  E-mail de acesso (Aluno, Professor ou Admin)
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="aluno@sua-escola.com"
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/50"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Senha</label>
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    className="text-[11px] font-semibold text-violet-600 dark:text-violet-400 hover:underline"
                  >
                    Esqueci minha senha
                  </button>
                </div>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    type={showPass ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-10 pr-10 py-2.5 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    aria-label="Mostrar ou ocultar senha"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white text-sm font-semibold shadow-lg shadow-violet-600/20 transition-all cursor-pointer"
              >
                {submitting ? 'Entrando...' : 'Entrar com E-mail e Senha'}
              </button>
            </form>

            {authError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-600 dark:text-rose-300">
                {authError}
              </div>
            )}

            {resetFeedback && (
              <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 px-4 py-2.5 text-xs text-blue-600 dark:text-blue-300">
                {resetFeedback}
              </div>
            )}

            <div className="relative flex items-center py-1">
              <div className="flex-1 border-t border-slate-200 dark:border-slate-800" />
              <span className="px-3 text-[11px] font-semibold text-slate-400 uppercase">ou continue com</span>
              <div className="flex-1 border-t border-slate-200 dark:border-slate-800" />
            </div>

            <button
              onClick={signInWithGoogle}
              className="w-full inline-flex items-center justify-center gap-3 px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#1B2242] hover:border-violet-500 text-slate-800 dark:text-white font-semibold text-sm transition-all cursor-pointer"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.38-1.58 4.05-5.27 4.05-3.17 0-5.76-2.62-5.76-5.86s2.59-5.86 5.76-5.86c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.78 3.88 14.69 3 12.17 3 7.1 3 3 7.1 3 12.27s4.1 9.27 9.17 9.27c5.3 0 8.81-3.72 8.81-8.97 0-.6-.06-1.06-.15-1.47z"
                />
              </svg>
              Entrar com conta Google
            </button>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-2.5 text-xs text-slate-600 dark:text-slate-300">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                7 habilidades CEFR
              </span>
              <span className="flex items-center gap-1.5">
                <PenTool className="w-3.5 h-3.5 text-violet-500 shrink-0" />
                Correção com anotações
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                Aulas semanais fixas
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                Pastas e links múltiplos
              </span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

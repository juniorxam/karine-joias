import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Toaster } from "sonner";
import Storefront from "./Storefront";
import "./index.css";
import "./storefront-ui.css";

// Public visitors should not download the private dashboards and their dependencies.
const PrivateApp = lazy(() => import("./App"));
const initialUrl = new URL(window.location.href);
const initialAuthType = new URLSearchParams(initialUrl.hash.replace(/^#/, "")).get("type")
  || initialUrl.searchParams.get("type");
// Customer verification/recovery callbacks on /minha-conta belong to the
// storefront's separate Auth session, never to the management application.
const isCustomerEntry = /^\/minha-conta(?:\/|$)/.test(initialUrl.pathname);
const isPrivateEntry = !isCustomerEntry && (
  initialUrl.pathname.startsWith("/vendedora")
  || initialUrl.pathname.startsWith("/gestao")
  || initialAuthType === "invite"
  || initialAuthType === "signup"
  || initialAuthType === "recovery"
);

type Props = { children: ReactNode };
type State = { hasError: boolean };

class AppErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Violetta: erro não tratado na interface", error, info);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <div className="brand auth-brand">
            <div className="brand-mark">V</div>
            <div><strong>Violetta</strong><span>JOIAS E SEMIJOIAS</span></div>
          </div>
          <p className="eyebrow">OPS</p>
          <h1>Algo saiu do lugar.</h1>
          <p className="auth-description">
            A página encontrou um erro inesperado. Tente recarregar; seus dados salvos no servidor permanecem protegidos.
          </p>
          <button className="primary auth-submit" onClick={() => window.location.reload()}>
            Recarregar página
          </button>
        </section>
      </main>
    );
  }
}

createRoot(document.getElementById("root")!).render(
  <AppErrorBoundary>
    {isPrivateEntry
      ? <Suspense fallback={<div className="auth-shell"><p className="auth-description" role="status">Carregando…</p></div>}><PrivateApp /></Suspense>
      : <Storefront />}
    <Toaster position="bottom-right" />
  </AppErrorBoundary>,
);

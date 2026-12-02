// Routes: /  página principal (Cliente | Administración) · /order  cliente · /admin  administración.
// The technical status lives inside admin (Sistema tab); old /status links redirect there.
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import Icon from "./components/Icon";
import { ToastProvider } from "./components/Toast";
import AdminPage from "./pages/AdminPage";
import CustomerPage from "./pages/CustomerPage";
import Landing from "./pages/Landing";
import "./styles.css";

function Header() {
  const { pathname } = useLocation();
  if (pathname === "/") return null;
  const role = pathname.startsWith("/admin") ? "Centro de control" : "Cliente";
  return (
    <header className="app-header">
      <Link to="/" className="brand">
        <span className="brand-mark"><Icon name="coffee" size={22} /></span>
        <span><strong>RoboCoffee</strong><small>{role}</small></span>
      </Link>
      <Link to="/" className="btn header-btn"><Icon name="home" size={16} /> <span className="hide-sm">Inicio</span></Link>
    </header>
  );
}

function Footer() {
  const { pathname } = useLocation();
  if (pathname.startsWith("/order")) return null;     // customer: clean, kiosk-like
  return (
    <footer className="app-footer">
      <span>© 2026 RoboCoffee · Café con robot mesero OAK9</span>
      <span><Link to="/">Inicio</Link> · <Link to="/order">Cliente</Link> · <Link to="/admin">Administración</Link></span>
    </footer>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <div className="shell">
          <Header />
          <div className="shell-main">
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/order" element={<CustomerPage />} />
              <Route path="/admin" element={<AdminPage />} />
              <Route path="/status" element={<Navigate to="/admin?tab=system" replace />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>
          <Footer />
        </div>
      </ToastProvider>
    </BrowserRouter>
  );
}

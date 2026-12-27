import { MiniApp } from './miniapp/MiniApp';
import { AdminApp } from './admin/AdminApp';

export function App() {
  const path = window.location.pathname;
  const isAdmin = path === '/admin' || path.startsWith('/admin/');
  return isAdmin ? <AdminApp /> : <MiniApp />;
}

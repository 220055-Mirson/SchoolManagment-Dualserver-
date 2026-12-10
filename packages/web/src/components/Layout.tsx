import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { navItems, roleLabels } from "../lib/labels";

export default function Layout() {
  const { user, logout } = useAuth();
  const items = navItems.filter((item) => user && item.roles.includes(user.role));

  return (
    <div className="flex min-h-screen">
      <aside className="flex w-60 shrink-0 flex-col bg-slate-900 text-slate-100">
        <div className="px-5 py-5 text-lg font-semibold">Smart School</div>
        <nav className="flex-1 space-y-1 px-3">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              className={({ isActive }) =>
                `block rounded-md px-3 py-2 text-sm ${
                  isActive ? "bg-slate-700 text-white" : "text-slate-300 hover:bg-slate-800"
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-700 p-4 text-sm">
          <div className="font-medium">{user?.fullName}</div>
          <div className="text-slate-400">{user && roleLabels[user.role]}</div>
          <button onClick={logout} className="mt-3 text-slate-300 underline hover:text-white">
            Terminar sessão
          </button>
        </div>
      </aside>
      <main className="flex-1 p-8">
        <Outlet />
      </main>
    </div>
  );
}
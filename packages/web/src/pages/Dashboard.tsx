import { Link } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { navItems, roleLabels } from "../lib/labels";

export default function Dashboard() {
  const { user } = useAuth();
  if (!user) return null;
  const shortcuts = navItems.filter((item) => item.to !== "/" && item.roles.includes(user.role));

  return (
    <div>
      <h1 className="text-2xl font-semibold">Bem-vindo, {user.fullName}</h1>
      <p className="mt-1 text-slate-600">Perfil: {roleLabels[user.role]}</p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {shortcuts.map((item) => (
          <Link key={item.to} to={item.to} className="rounded-lg bg-white p-5 shadow-sm hover:shadow">
            <div className="font-medium">{item.label}</div>
            <div className="mt-1 text-sm text-slate-500">{item.description}</div>
          </Link>
        ))}
      </div>
    </div>
  );
}
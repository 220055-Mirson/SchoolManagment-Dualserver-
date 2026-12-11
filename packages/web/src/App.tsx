import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import { useAuth, type Role } from "./lib/auth";
import Dashboard from "./pages/Dashboard";
import Login from "./pages/Login";
import Users from "./pages/Users";
import ClassDetailPage from "./pages/ClassDetail";
import Classes from "./pages/Classes";
import Subjects from "./pages/Subjects";

function RequireAuth({ roles }: { roles?: Role[] }) {
    const { user, loading } = useAuth();
    if (loading) return <p className="p-8 text-slate-500">A carregar…</p>;
    if (!user) return <Navigate to="/entrar" replace />;
    if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
    return <Outlet />;
}

export default function App() {
    return (
        <Routes>
            <Route path="/entrar" element={<Login />} />
            <Route element={<RequireAuth />}>
                <Route element={<Layout />}>
                    <Route index element={<Dashboard />} />
                    <Route element={<RequireAuth roles={["admin", "secretary", "finance"]} />}>
                        <Route path="turmas" element={<Classes />} />
                        <Route path="turmas/:id" element={<ClassDetailPage />} />
                        <Route path="disciplinas" element={<Subjects />} />
                    </Route>
                    <Route element={<RequireAuth roles={["admin", "secretary"]} />}>
                        <Route path="utilizadores" element={<Users />} />
                    </Route>
                </Route>
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
    );
}
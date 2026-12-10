import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import { useAuth, type Role } from "../lib/auth";
import { roleLabels } from "../lib/labels";
import { Button, ErrorBox, Field, Input, Modal, Select } from "../components/ui";

interface UserRow {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  isActive: boolean;
}

interface UserList {
  page: number;
  pageSize: number;
  items: UserRow[];
}

const PAGE_SIZE = 20;
const allRoles = Object.keys(roleLabels) as Role[];

export default function Users() {
  const { user: me } = useAuth();
  const [role, setRole] = useState<Role | "">("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [data, setData] = useState<UserList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  // A secretaria só cria professores e alunos
  const creatableRoles: Role[] = me?.role === "admin" ? allRoles : ["teacher", "student"];

  const canManage = (u: UserRow) => {
    if (!me || u.id === me.id) return false;
    return me.role === "admin" || u.role === "teacher" || u.role === "student";
  };

  // Pesquisa com pequena espera, para não pedir a cada tecla
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({ page: String(page) });
    if (role) params.set("role", role);
    if (query) params.set("search", query);
    api<UserList>(`/users?${params}`)
      .then((list) => {
        if (cancelled) return;
        setData(list);
        setError(null);
      })
      .catch((err) => !cancelled && setError(err.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [role, query, page, reloadKey]);

  async function toggleActive(u: UserRow) {
    try {
      await api(`/users/${u.id}`, { method: "PATCH", body: { isActive: !u.isActive } });
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Erro inesperado.");
    }
  }

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Utilizadores</h1>
        <Button onClick={() => setShowCreate(true)}>Novo utilizador</Button>
      </div>

      <div className="mb-4 flex gap-3">
        <Input
          placeholder="Pesquisar por nome ou email…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="w-56">
          <Select
            value={role}
            onChange={(e) => {
              setRole(e.target.value as Role | "");
              setPage(1);
            }}
          >
            <option value="">Todos os perfis</option>
            {allRoles.map((r) => (
              <option key={r} value={r}>
                {roleLabels[r]}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {error && (
        <div className="mb-4">
          <ErrorBox message={error} />
        </div>
      )}

      <div className="overflow-x-auto rounded-lg bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-3 font-medium">Nome</th>
              <th className="px-4 py-3 font-medium">Email</th>
              <th className="px-4 py-3 font-medium">Perfil</th>
              <th className="px-4 py-3 font-medium">Estado</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {loading && !data && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                  A carregar…
                </td>
              </tr>
            )}
            {data?.items.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                  Nenhum utilizador encontrado.
                </td>
              </tr>
            )}
            {data?.items.map((u) => (
              <tr key={u.id} className="border-b border-slate-100 last:border-0">
                <td className="px-4 py-3 font-medium">{u.fullName}</td>
                <td className="px-4 py-3 text-slate-600">{u.email}</td>
                <td className="px-4 py-3">{roleLabels[u.role]}</td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      u.isActive ? "bg-green-100 text-green-700" : "bg-slate-200 text-slate-600"
                    }`}
                  >
                    {u.isActive ? "Activo" : "Inactivo"}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  {canManage(u) && (
                    <button onClick={() => toggleActive(u)} className="text-blue-600 hover:underline">
                      {u.isActive ? "Desactivar" : "Activar"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
        <span>Página {page}</span>
        <div className="flex gap-2">
          <Button variant="secondary" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
            Anterior
          </Button>
          <Button
            variant="secondary"
            disabled={!data || data.items.length < PAGE_SIZE}
            onClick={() => setPage((p) => p + 1)}
          >
            Seguinte
          </Button>
        </div>
      </div>

      {showCreate && (
        <CreateUserModal
          roles={creatableRoles}
          onClose={() => setShowCreate(false)}
          onCreated={() => {
            setShowCreate(false);
            setReloadKey((k) => k + 1);
          }}
        />
      )}
    </div>
  );
}

function CreateUserModal({
  roles,
  onClose,
  onCreated,
}: {
  roles: Role[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [role, setRole] = useState<Role>(roles[0]);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [studentNumber, setStudentNumber] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [guardianName, setGuardianName] = useState("");
  const [guardianPhone, setGuardianPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ field: string; message: string }[]>([]);

  const errorFor = (field: string) => fieldErrors.find((f) => f.field === field)?.message;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors([]);

    const body: Record<string, unknown> = { role, fullName: fullName.trim(), email: email.trim(), password };
    if (role === "teacher" && phone.trim()) body.phone = phone.trim();
    if (role === "student") {
      body.studentNumber = studentNumber.trim();
      if (birthDate) body.birthDate = birthDate;
      if (guardianName.trim()) body.guardianName = guardianName.trim();
      if (guardianPhone.trim()) body.guardianPhone = guardianPhone.trim();
    }

    try {
      await api("/users", { method: "POST", body });
      onCreated();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setError("Erro inesperado.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Novo utilizador" onClose={onClose}>
      <form onSubmit={onSubmit} className="space-y-4">
        {error && <ErrorBox message={error} />}
        <Field label="Perfil" error={errorFor("role")}>
          <Select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {roles.map((r) => (
              <option key={r} value={r}>
                {roleLabels[r]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Nome completo" error={errorFor("fullName")}>
          <Input value={fullName} onChange={(e) => setFullName(e.target.value)} required />
        </Field>
        <Field label="Email" error={errorFor("email")}>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Field label="Palavra-passe inicial (mínimo 8 caracteres)" error={errorFor("password")}>
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>

        {role === "teacher" && (
          <Field label="Telefone" error={errorFor("phone")}>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
        )}

        {role === "student" && (
          <>
            <Field label="Número de estudante" error={errorFor("studentNumber")}>
              <Input value={studentNumber} onChange={(e) => setStudentNumber(e.target.value)} required />
            </Field>
            <Field label="Data de nascimento" error={errorFor("birthDate")}>
              <Input type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} />
            </Field>
            <Field label="Encarregado de educação" error={errorFor("guardianName")}>
              <Input value={guardianName} onChange={(e) => setGuardianName(e.target.value)} />
            </Field>
            <Field label="Telefone do encarregado" error={errorFor("guardianPhone")}>
              <Input value={guardianPhone} onChange={(e) => setGuardianPhone(e.target.value)} />
            </Field>
          </>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "A criar…" : "Criar"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
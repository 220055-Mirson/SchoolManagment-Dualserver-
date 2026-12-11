import { useState, type FormEvent } from "react";
import { api, errorMessage, fieldErrorOf } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useFetch } from "../lib/hooks";
import { canWriteAcademic } from "../lib/permissions";
import type { Subject } from "../lib/types";
import { Button, ErrorBox, Field, Input, Modal } from "../components/ui";

export default function Subjects() {
  const { user } = useAuth();
  const canWrite = canWriteAcademic(user?.role);
  const { data, loading, error, reload } = useFetch<{ items: Subject[] }>("/academic/subjects");
  const [editing, setEditing] = useState<Subject | "new" | null>(null);

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Disciplinas</h1>
        {canWrite && <Button onClick={() => setEditing("new")}>Nova disciplina</Button>}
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
              <th className="px-4 py-3 font-medium">Código</th>
              <th className="px-4 py-3 font-medium">Nome</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {loading && !data && (
              <tr>
                <td colSpan={3} className="px-4 py-6 text-center text-slate-500">A carregar…</td>
              </tr>
            )}
            {data?.items.length === 0 && (
              <tr>
                <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                  Ainda não há disciplinas.
                </td>
              </tr>
            )}
            {data?.items.map((s) => (
              <tr key={s.id} className="border-b border-slate-100 last:border-0">
                <td className="px-4 py-3 font-mono text-slate-600">{s.code}</td>
                <td className="px-4 py-3 font-medium">{s.name}</td>
                <td className="px-4 py-3 text-right">
                  {canWrite && (
                    <button onClick={() => setEditing(s)} className="text-blue-600 hover:underline">
                      Editar
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <SubjectModal
          subject={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function SubjectModal({
  subject,
  onClose,
  onSaved,
}: {
  subject: Subject | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [code, setCode] = useState(subject?.code ?? "");
  const [name, setName] = useState(subject?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const body = { code: code.trim(), name: name.trim() };
      if (subject) await api(`/academic/subjects/${subject.id}`, { method: "PATCH", body });
      else await api("/academic/subjects", { method: "POST", body });
      onSaved();
    } catch (error) {
      setErr(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={subject ? "Editar disciplina" : "Nova disciplina"} onClose={onClose}>
      <form onSubmit={onSubmit} className="space-y-4">
        {err !== null && <ErrorBox message={errorMessage(err)} />}
        <Field label="Código (ex.: MAT)" error={fieldErrorOf(err, "code")}>
          <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={20} required />
        </Field>
        <Field label="Nome" error={fieldErrorOf(err, "name")}>
          <Input value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={busy}>{busy ? "A guardar…" : "Guardar"}</Button>
        </div>
      </form>
    </Modal>
  );
}
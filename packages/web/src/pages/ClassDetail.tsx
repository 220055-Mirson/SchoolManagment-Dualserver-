import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useDebounced, useFetch } from "../lib/hooks";
import { canWriteAcademic } from "../lib/permissions";
import {
  gradeLabel,
  type ClassDetail,
  type ClassItem,
  type StudentLite,
  type Subject,
  type TeacherLite,
} from "../lib/types";
import ClassModal from "../components/ClassModal";
import { Button, ErrorBox, Field, Input, Modal, Select } from "../components/ui";

type EnrolledStudent = ClassDetail["students"][number];

export default function ClassDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const canWrite = canWriteAcademic(user?.role);
  const { data: cls, loading, error, reload } = useFetch<ClassDetail>(`/academic/classes/${id}`);
  const [modal, setModal] = useState<"edit" | "enroll" | "assign" | null>(null);
  const [transferring, setTransferring] = useState<EnrolledStudent | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function remove(path: string, question: string) {
    if (!window.confirm(question)) return;
    try {
      await api(path, { method: "DELETE" });
      setActionError(null);
      reload();
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }

  if (loading && !cls) return <p className="text-slate-500">A carregar…</p>;
  if (error && !cls) return <ErrorBox message={error} />;
  if (!cls) return null;

  return (
    <div className="space-y-8">
      <div>
        <Link to="/turmas" className="text-sm text-blue-600 hover:underline">← Turmas</Link>
        <div className="mt-2 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold">Turma {cls.name}</h1>
            <p className="text-slate-600">{gradeLabel(cls.gradeLevel)} · Ano lectivo {cls.schoolYear}</p>
          </div>
          {canWrite && <Button variant="secondary" onClick={() => setModal("edit")}>Editar turma</Button>}
        </div>
      </div>

      {actionError && <ErrorBox message={actionError} />}

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Alunos matriculados ({cls.students.length})</h2>
          {canWrite && <Button onClick={() => setModal("enroll")}>Matricular aluno</Button>}
        </div>
        <div className="overflow-x-auto rounded-lg bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-medium">Nº</th>
                <th className="px-4 py-3 font-medium">Nome</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {cls.students.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                    Ainda não há alunos matriculados.
                  </td>
                </tr>
              )}
              {cls.students.map((s) => (
                <tr key={s.enrollmentId} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-3 font-mono text-slate-600">{s.studentNumber}</td>
                  <td className="px-4 py-3 font-medium">{s.fullName}</td>
                  <td className="space-x-4 px-4 py-3 text-right">
                    {canWrite && (
                      <>
                        <button onClick={() => setTransferring(s)} className="text-blue-600 hover:underline">
                          Transferir
                        </button>
                        <button
                          onClick={() =>
                            remove(
                              `/academic/enrollments/${s.enrollmentId}`,
                              `Remover a matrícula de ${s.fullName} nesta turma?`
                            )
                          }
                          className="text-red-600 hover:underline"
                        >
                          Remover
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Professores e disciplinas ({cls.assignments.length})</h2>
          {canWrite && <Button onClick={() => setModal("assign")}>Atribuir professor</Button>}
        </div>
        <div className="overflow-x-auto rounded-lg bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-medium">Disciplina</th>
                <th className="px-4 py-3 font-medium">Professor</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {cls.assignments.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                    Nenhum professor atribuído a esta turma.
                  </td>
                </tr>
              )}
              {cls.assignments.map((a) => (
                <tr key={a.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-3 font-medium">{a.subjectName}</td>
                  <td className="px-4 py-3">{a.teacherName}</td>
                  <td className="px-4 py-3 text-right">
                    {canWrite && (
                      <button
                        onClick={() =>
                          remove(
                            `/academic/assignments/${a.id}`,
                            `Remover ${a.teacherName} de ${a.subjectName} nesta turma?`
                          )
                        }
                        className="text-red-600 hover:underline"
                      >
                        Remover
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {modal === "edit" && (
        <ClassModal
          cls={cls}
          defaultYear={cls.schoolYear}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null);
            reload();
          }}
        />
      )}
      {modal === "enroll" && (
        <EnrollModal
          classId={cls.id}
          enrolledIds={new Set(cls.students.map((s) => s.id))}
          onChanged={reload}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "assign" && (
        <AssignModal
          classId={cls.id}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null);
            reload();
          }}
        />
      )}
      {transferring && (
        <TransferModal
          student={transferring}
          current={cls}
          onClose={() => setTransferring(null)}
          onSaved={() => {
            setTransferring(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

// Matricula vários alunos seguidos: a janela fica aberta até carregares em "Concluir"
function EnrollModal({
  classId,
  enrolledIds,
  onChanged,
  onClose,
}: {
  classId: string;
  enrolledIds: Set<string>;
  onChanged: () => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const query = useDebounced(search.trim(), 300);
  const { data, loading } = useFetch<{ items: StudentLite[] }>(
    `/academic/students${query ? `?search=${encodeURIComponent(query)}` : ""}`
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const candidates = (data?.items ?? []).filter((s) => !enrolledIds.has(s.id));

  async function enroll(studentId: string) {
    setBusyId(studentId);
    setError(null);
    try {
      await api("/academic/enrollments", { method: "POST", body: { studentId, classId } });
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Modal title="Matricular aluno" onClose={onClose}>
      <div className="space-y-4">
        {error && <ErrorBox message={error} />}
        <Input
          placeholder="Pesquisar por nome ou número de estudante…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          autoFocus
        />
        <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200">
          {loading && !data && <li className="px-3 py-4 text-sm text-slate-500">A carregar…</li>}
          {data && candidates.length === 0 && (
            <li className="px-3 py-4 text-sm text-slate-500">Nenhum aluno disponível.</li>
          )}
          {candidates.map((s) => (
            <li key={s.id} className="flex items-center justify-between px-3 py-2 text-sm">
              <span>
                <span className="font-medium">{s.fullName}</span>
                <span className="ml-2 font-mono text-slate-500">{s.studentNumber}</span>
              </span>
              <Button disabled={busyId === s.id} onClick={() => enroll(s.id)}>
                Matricular
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>Concluir</Button>
        </div>
      </div>
    </Modal>
  );
}

function AssignModal({
  classId,
  onClose,
  onSaved,
}: {
  classId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const subjects = useFetch<{ items: Subject[] }>("/academic/subjects");
  const teachers = useFetch<{ items: TeacherLite[] }>("/academic/teachers");
  const [subjectId, setSubjectId] = useState("");
  const [teacherId, setTeacherId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/academic/assignments", { method: "POST", body: { teacherId, subjectId, classId } });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Atribuir professor" onClose={onClose}>
      <form onSubmit={onSubmit} className="space-y-4">
        {error && <ErrorBox message={error} />}
        <Field label="Disciplina">
          <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} required>
            <option value="">Escolhe a disciplina…</option>
            {subjects.data?.items.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Professor">
          <Select value={teacherId} onChange={(e) => setTeacherId(e.target.value)} required>
            <option value="">Escolhe o professor…</option>
            {teachers.data?.items.map((t) => (
              <option key={t.id} value={t.id}>{t.fullName}</option>
            ))}
          </Select>
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={busy}>{busy ? "A guardar…" : "Atribuir"}</Button>
        </div>
      </form>
    </Modal>
  );
}

function TransferModal({
  student,
  current,
  onClose,
  onSaved,
}: {
  student: EnrolledStudent;
  current: ClassDetail;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { data } = useFetch<{ items: ClassItem[] }>(`/academic/classes?schoolYear=${current.schoolYear}`);
  const [classId, setClassId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const options = (data?.items ?? []).filter((c) => c.id !== current.id);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/academic/enrollments/${student.enrollmentId}`, { method: "PATCH", body: { classId } });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Transferir ${student.fullName}`} onClose={onClose}>
      <form onSubmit={onSubmit} className="space-y-4">
        {error && <ErrorBox message={error} />}
        <Field label={`Nova turma (ano lectivo ${current.schoolYear})`}>
          <Select value={classId} onChange={(e) => setClassId(e.target.value)} required>
            <option value="">Escolhe a turma…</option>
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {gradeLabel(c.gradeLevel)}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={busy || !classId}>{busy ? "A transferir…" : "Transferir"}</Button>
        </div>
      </form>
    </Modal>
  );
}
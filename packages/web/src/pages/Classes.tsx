import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useFetch } from "../lib/hooks";
import { canWriteAcademic } from "../lib/permissions";
import { gradeLabel, type ClassItem } from "../lib/types";
import ClassModal from "../components/ClassModal";
import { Button, ErrorBox, Select } from "../components/ui";

export default function Classes() {
  const { user } = useAuth();
  const canWrite = canWriteAcademic(user?.role);
  const currentYear = new Date().getFullYear();
  const years = [currentYear + 1, currentYear, currentYear - 1, currentYear - 2];
  const [year, setYear] = useState(String(currentYear));
  const [creating, setCreating] = useState(false);
  const { data, loading, error, reload } = useFetch<{ items: ClassItem[] }>(
    `/academic/classes${year ? `?schoolYear=${year}` : ""}`
  );

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Turmas</h1>
        {canWrite && <Button onClick={() => setCreating(true)}>Nova turma</Button>}
      </div>

      <div className="mb-4 w-48">
        <Select value={year} onChange={(e) => setYear(e.target.value)}>
          <option value="">Todos os anos</option>
          {years.map((y) => (
            <option key={y} value={y}>Ano lectivo {y}</option>
          ))}
        </Select>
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
              <th className="px-4 py-3 font-medium">Turma</th>
              <th className="px-4 py-3 font-medium">Classe</th>
              <th className="px-4 py-3 font-medium">Ano lectivo</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {loading && !data && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-slate-500">A carregar…</td>
              </tr>
            )}
            {data?.items.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                  Não há turmas neste ano lectivo.
                </td>
              </tr>
            )}
            {data?.items.map((c) => (
              <tr key={c.id} className="border-b border-slate-100 last:border-0">
                <td className="px-4 py-3 font-medium">{c.name}</td>
                <td className="px-4 py-3">{gradeLabel(c.gradeLevel)}</td>
                <td className="px-4 py-3">{c.schoolYear}</td>
                <td className="px-4 py-3 text-right">
                  <Link to={`/turmas/${c.id}`} className="text-blue-600 hover:underline">Abrir</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {creating && (
        <ClassModal
          cls={null}
          defaultYear={Number(year) || currentYear}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            reload();
          }}
        />
      )}
    </div>
  );
}
import { useState, type FormEvent } from "react";
import { api, errorMessage, fieldErrorOf } from "../lib/api";
import { gradeLabel, type ClassItem } from "../lib/types";
import { Button, ErrorBox, Field, Input, Modal, Select } from "./ui";

export default function ClassModal({
  cls,
  defaultYear,
  onClose,
  onSaved,
}: {
  cls: ClassItem | null;
  defaultYear: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(cls?.name ?? "");
  const [gradeLevel, setGradeLevel] = useState(String(cls?.gradeLevel ?? 8));
  const [schoolYear, setSchoolYear] = useState(String(cls?.schoolYear ?? defaultYear));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);

  const thisYear = new Date().getFullYear();
  const years = [thisYear + 1, thisYear, thisYear - 1];

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (cls) {
        await api(`/academic/classes/${cls.id}`, {
          method: "PATCH",
          body: { name: name.trim(), gradeLevel: Number(gradeLevel) },
        });
      } else {
        await api("/academic/classes", {
          method: "POST",
          body: { name: name.trim(), gradeLevel: Number(gradeLevel), schoolYear: Number(schoolYear) },
        });
      }
      onSaved();
    } catch (error) {
      setErr(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={cls ? "Editar turma" : "Nova turma"} onClose={onClose}>
      <form onSubmit={onSubmit} className="space-y-4">
        {err !== null && <ErrorBox message={errorMessage(err)} />}
        <Field label="Nome da turma (ex.: 8A)" error={fieldErrorOf(err, "name")}>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} required />
        </Field>
        <Field label="Classe" error={fieldErrorOf(err, "gradeLevel")}>
          <Select value={gradeLevel} onChange={(e) => setGradeLevel(e.target.value)}>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>{gradeLabel(n)}</option>
            ))}
          </Select>
        </Field>
        {!cls && (
          <Field label="Ano lectivo" error={fieldErrorOf(err, "schoolYear")}>
            <Select value={schoolYear} onChange={(e) => setSchoolYear(e.target.value)}>
              {years.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </Select>
          </Field>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={busy}>{busy ? "A guardar…" : "Guardar"}</Button>
        </div>
      </form>
    </Modal>
  );
}
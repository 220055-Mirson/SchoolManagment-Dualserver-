import type { Role } from "./auth";

export const roleLabels: Record<Role, string> = {
  admin: "Administrador",
  secretary: "Secretaria",
  finance: "Finanças",
  teacher: "Professor",
  student: "Aluno",
};

export interface NavItem {
  to: string;
  label: string;
  description: string;
  roles: Role[];
}

// Os próximos módulos (turmas, pautas, finanças...) entram aqui
export const navItems: NavItem[] = [
  { to: "/", label: "Painel", description: "Visão geral", roles: ["admin", "secretary", "finance"] },
  {
    to: "/turmas",
    label: "Turmas",
    description: "Turmas, alunos matriculados e professores por disciplina",
    roles: ["admin", "secretary", "finance"],
  },
  {
    to: "/disciplinas",
    label: "Disciplinas",
    description: "Lista de disciplinas da escola",
    roles: ["admin", "secretary", "finance"],
  },
  {
    to: "/utilizadores",
    label: "Utilizadores",
    description: "Criar e gerir contas de funcionários, professores e alunos",
    roles: ["admin", "secretary"],
  },
];